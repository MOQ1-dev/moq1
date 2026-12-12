// The "real device" panel of the playground (its own chunk, loaded when the toggle is first switched
// on). It sits next to the twin on the device side: what the page reads and where it goes, then the
// browser's own device chooser, then the device's values read through the SDK codec. The studio
// preview can follow them. Nothing leaves the browser: no server, no storage.
//
// Its words follow the picked device ("real band", "real ring"). When the unit that was picked is of
// the other kind (the names map, else its advertisement says so) the panel and the [D] menu switch to
// the matching spec and say so.
//
// Shown only where Web Bluetooth exists (desktop Chrome and Edge on a secure page); the CI tests put
// the twin behind a mocked navigator.bluetooth, so no radio is ever touched there.

import { DEVICES, displayName, type Decoded, type DeviceId, type FieldValues } from "@moq1/sdk";
import type { Snapshot } from "@moq1/twin";
import { h } from "./dom.ts";
import type { Lang } from "./lang.ts";
import { RealBandClient, emptyValues, liveOverlay, type RealValues, type TextRead } from "./realband/client.ts";
import { rt, type Key } from "./realband/i18n.ts";
import {
  LinkError,
  WebBluetoothLink,
  describe,
  webBluetooth,
  type BluetoothLike,
  type BtDevice,
  type Failure,
} from "./realband/link.ts";
import "./realband/realband.css";
import { advertisedCategory, deviceOfKind, kindOf, knownDevice, remember, scanOptions, serviceLookup } from "./realband/scan.ts";
import { createCodec, deviceSpec } from "./session.ts";
import type { MeasureAccess } from "./measures/types.ts";

export interface RealBandOptions {
  lang: Lang;
  deviceId: string;
  /** Defaults to the browser's navigator.bluetooth. */
  bluetooth?: BluetoothLike;
  /** Values for the studio preview to lay over the twin's, or null to give it back to the twin. */
  onFollow(live: Partial<Snapshot> | null): void;
  /** The unit that was connected is of the other kind: the page switches its device menu to this one. */
  onDevice?(deviceId: string): void;
  /** The close button: the page switches the mode off. */
  onClose(): void;
  /** Every packet decoded from the connected unit (the tap game listens for button reports). */
  onPacket?(decoded: Decoded): void;
}

export interface RealBandHandle {
  readonly el: HTMLElement;
  setLang(lang: Lang): void;
  /** Another device was picked at the top: a running connection is closed (its spec changed). */
  setDevice(deviceId: string): void;
  /** For the measurements panel: a way to read the connected unit's settings, or null when no unit is
   *  connected. It reads only: the panel never writes to a real device. */
  access(): MeasureAccess | null;
  dispose(): void;
}

type Status = { key: Key; params?: Record<string, string | number> } | null;

export function createRealBand(root: HTMLElement, options: RealBandOptions): RealBandHandle {
  return new RealBand(root, options);
}

class RealBand implements RealBandHandle {
  readonly el: HTMLElement;
  private lang: Lang;
  private deviceId: string;
  private readonly bluetooth: BluetoothLike | undefined;
  private client: RealBandClient | null = null;
  private values: RealValues = emptyValues();
  /** The last set_time answer of the connected unit (its support flags), for the measurements panel. */
  private setTimeFields: Record<string, unknown> | null = null;
  private status: Status = null;
  private epoch = 0;
  private disposed = false;
  private noAdapter = false;
  private choosing = false;
  /** Which kind was switched to after the unit said what it is (cleared with the connection). */
  private switched: { kind: string; device: string } | null = null;
  /** Show the fix for a band an operating system holds (the chooser found nothing, or the reconnect failed). */
  private hint = false;
  /** A device this site was allowed before, of the picked kind: "reconnect to ..." */
  private offer: BtDevice | null = null;
  private offerRun = 0;
  private lookup: (charUuid: string) => string | undefined;
  private readonly rows = new Map<string, { dt: HTMLElement; dd: HTMLElement }>();
  private readonly relabel: (() => void)[] = [];

  private readonly perm = h("div", { class: "rb-perm", "data-testid": "real-permission" });
  private readonly allBox = h("input", { type: "checkbox", "data-testid": "real-all-devices" });
  private readonly connectBtn = h("button", { type: "button", class: "rb-connect", "data-testid": "real-connect" });
  private readonly reconnectBtn = h("button", { type: "button", class: "rb-connect", hidden: true, "data-testid": "real-reconnect" });
  private readonly reconnectNote = h("p", { class: "rb-note", hidden: true, "data-testid": "real-reconnect-note" });
  private readonly disconnectBtn = h("button", { type: "button", hidden: true, "data-testid": "real-disconnect" });
  private readonly statusLine = h("p", { class: "rb-status", role: "status", "aria-live": "polite", "data-testid": "real-status" });
  private readonly hintLine = h("p", { class: "rb-warn", hidden: true, "data-testid": "real-mouse-hint" });
  private readonly adapterLine = h("p", { class: "rb-warn", hidden: true, "data-testid": "real-no-adapter" });
  private readonly specLine = h("p", { class: "rb-note", hidden: true, "data-testid": "real-spec" });
  private readonly switchLine = h("p", { class: "rb-note", hidden: true, role: "status", "data-testid": "real-switched" });
  private readonly valuesBox = h("dl", { class: "rb-values", role: "group", hidden: true, "data-testid": "real-values" });
  // the version texts of the device hold the maker's model code: only a neutral line and a version
  // number are ever drawn (see textRead in client.ts)
  private readonly fwLine = h("p", { class: "rb-note", hidden: true, "data-testid": "real-firmware" });
  private readonly hwLine = h("p", { class: "rb-note", hidden: true, "data-testid": "real-hardware" });
  private readonly followBox = h("input", { type: "checkbox", checked: true, "data-testid": "real-follow" });
  private readonly followRow = h("div", { class: "rb-follow", hidden: true });

  constructor(
    root: HTMLElement,
    private readonly options: RealBandOptions,
  ) {
    this.lang = options.lang;
    this.deviceId = options.deviceId;
    this.lookup = serviceLookup(this.deviceId as DeviceId);
    this.bluetooth = options.bluetooth ?? webBluetooth();
    this.el = this.build();
    root.replaceChildren(this.el);
    this.applyLabels();
    this.render();
    void this.checkAdapter();
    void this.refreshOffer();
  }

  // --- the handle

  setLang(lang: Lang): void {
    this.lang = lang;
    this.applyLabels();
    this.render();
  }

  setDevice(deviceId: string): void {
    if (deviceId === this.deviceId) return;
    this.deviceId = deviceId;
    this.lookup = serviceLookup(deviceId as DeviceId);
    this.hint = false;
    if (this.client || this.status?.key === "connecting") this.disconnect(null);
    this.applyLabels();
    this.render();
    void this.refreshOffer();
  }

  access(): MeasureAccess | null {
    const client = this.client;
    if (!client || !this.values.link_up) return null;
    return {
      mode: "real",
      // only "read" requests are ever made through this (the panel has no switch in this mode)
      request: async (command, request) => (await client.request(command, request as FieldValues))?.fields,
      // the clock request was sent at connect; its answer is kept, a second one would set the clock again
      supportFields: async () => this.setTimeFields,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disconnect(null);
    this.disposed = true;
    this.el.remove();
  }

  // --- words

  /** The kind of the picked device: its words say "band" or "ring". */
  private kind(): string {
    return DEVICES[this.deviceId as DeviceId]?.category ?? "band";
  }

  private t(key: Key, params?: Record<string, string | number>): string {
    return rt(this.lang, key, params, this.kind());
  }

  private lab<T extends HTMLElement>(el: T, key: Key, attr: "text" | "aria-label" = "text"): T {
    const apply = () => {
      if (attr === "text") el.textContent = this.t(key);
      else el.setAttribute(attr, this.t(key));
    };
    this.relabel.push(apply);
    return el;
  }

  private applyLabels(): void {
    for (const apply of this.relabel) apply();
  }

  // --- building

  private build(): HTMLElement {
    const headingId = "rb-heading";
    const close = this.lab(h("button", { type: "button", class: "rb-close", "data-testid": "real-close" }, "[x]"), "close", "aria-label");
    close.addEventListener("click", () => this.options.onClose());
    this.perm.append(
      this.lab(h("p", { class: "rb-intro" }), "intro"),
      this.lab(h("h3", {}), "readsHeading"),
      this.lab(h("p", { "data-testid": "real-reads" }), "reads"),
      this.lab(h("h3", {}), "staysHeading"),
      this.lab(h("p", { "data-testid": "real-stays" }), "stays"),
      this.lab(h("p", {}), "chooser"),
      this.lab(h("p", { class: "rb-note" }), "wellness"),
      this.lab(h("p", { class: "rb-note", "data-testid": "real-confidence" }), "confidence"),
      h("label", { class: "rb-check" }, this.allBox, " ", this.lab(h("span", {}), "allDevices")),
    );
    this.connectBtn.addEventListener("click", () => void this.connect(null));
    this.reconnectBtn.addEventListener("click", () => void this.connect(this.offer));
    this.disconnectBtn.addEventListener("click", () => this.disconnect("disconnected"));
    this.followBox.addEventListener("change", () => this.follow());
    this.followRow.append(
      h("label", { class: "rb-check" }, this.followBox, " ", this.lab(h("span", {}), "follow")),
      this.lab(h("p", { class: "rb-note" }), "followNote"),
    );
    this.lab(this.valuesBox, "valuesAria", "aria-label");
    this.lab(this.adapterLine, "noAdapter");
    this.lab(this.disconnectBtn, "disconnect");
    this.lab(this.connectBtn, "connect");
    this.lab(this.hintLine, "mouse");
    this.lab(this.reconnectNote, "reconnectNote");
    return h(
      "section",
      { class: "rb", "aria-labelledby": headingId, "data-testid": "real-band" },
      h("header", { class: "rb-head" }, this.lab(h("h2", { id: headingId }), "heading"), close),
      this.perm,
      this.adapterLine,
      h("div", { class: "rb-actions" }, this.connectBtn, this.reconnectBtn, this.disconnectBtn),
      this.reconnectNote,
      this.statusLine,
      this.hintLine,
      this.specLine,
      this.switchLine,
      this.valuesBox,
      this.fwLine,
      this.hwLine,
      this.followRow,
    );
  }

  private async checkAdapter(): Promise<void> {
    try {
      const ok = await this.bluetooth?.getAvailability?.();
      this.noAdapter = ok === false;
    } catch {
      this.noAdapter = false;
    }
    if (!this.disposed) this.render();
  }

  /** Look for a device this site was allowed before, of the picked kind. Never blocks the panel: a
   *  browser without `getDevices` (or one that fails) simply offers nothing. */
  private async refreshOffer(): Promise<void> {
    const run = ++this.offerRun;
    if (this.offer) {
      this.offer = null;
      this.render();
    }
    const bluetooth = this.bluetooth;
    if (!bluetooth) return;
    const found = await knownDevice(bluetooth, this.deviceId as DeviceId);
    if (this.disposed || run !== this.offerRun) return;
    this.offer = found;
    this.render();
  }

  // --- connecting

  /** Open the browser's chooser, or (with `known`) the link of a device this site was allowed before. */
  private async connect(known: BtDevice | null): Promise<void> {
    if (this.client || this.choosing) return;
    const bluetooth = this.bluetooth;
    if (!bluetooth) {
      this.setStatus({ key: "fail_unsupported" });
      return;
    }
    const serviceOf = (charUuid: string) => this.lookup(charUuid);
    const epoch = ++this.epoch;
    this.hint = false;
    // the chooser has to open inside this click: nothing is awaited before requestDevice
    const opening = known
      ? WebBluetoothLink.connectTo(known, serviceOf, advertisedCategory)
      : WebBluetoothLink.open(bluetooth, scanOptions(this.deviceId as DeviceId, this.allBox.checked), serviceOf, advertisedCategory);
    // the button stays off until the browser's chooser is closed, even if the panel was reset meanwhile
    this.choosing = true;
    this.setStatus({ key: "connecting" });
    let link: WebBluetoothLink;
    try {
      link = await opening;
    } catch (err) {
      this.choosing = false;
      if (epoch === this.epoch) this.fail(err, known !== null);
      else this.render();
      return;
    }
    this.choosing = false;
    if (epoch !== this.epoch || this.disposed) {
      link.close();
      this.render();
      return;
    }
    // which kind is it: the names map wins, then what its advertisement said; the panel and the
    // device menu follow it
    const kind = kindOf(link.name, link.advertised);
    remember(link.id, kind);
    if (kind && kind !== this.kind()) {
      const next = deviceOfKind(this.deviceId as DeviceId, kind);
      if (next) this.switchTo(next, kind);
    }
    const deviceId = this.deviceId as DeviceId;
    let client: RealBandClient;
    try {
      client = new RealBandClient(link, createCodec(deviceSpec(deviceId)));
    } catch (err) {
      link.close();
      this.fail(err, false);
      return;
    }
    this.client = client;
    // the friendly name (stand name map): the advertised name holds a model code and is never shown
    const name = link.name ? displayName(link.name, DEVICES[deviceId].category) : this.t("noName");
    client.on((ev) => {
      if (this.client !== client) return;
      if (ev.type === "packet" && ev.decoded.command === "set_time") this.setTimeFields = ev.decoded.fields;
      if (ev.type === "packet") this.options.onPacket?.(ev.decoded);
      if (ev.type === "values") {
        this.values = ev.values;
        // back after a drop
        if (ev.values.link_up && this.status?.key === "lost") this.setStatus({ key: "connected", params: { name } });
        this.renderValues();
        this.follow();
      } else if (ev.type === "down") {
        // a reason is only ever the browser's own text; without one the sentence has no parenthesis
        this.setStatus({ key: ev.final ? "lostFinal" : "lost", params: { reason: ev.reason ? ` (${ev.reason})` : "" } });
        if (ev.final) this.disconnect(null);
      }
    });
    this.setStatus({ key: "starting", params: { name } });
    try {
      await client.start();
    } catch (err) {
      if (this.client === client) {
        this.disconnect(null);
        this.fail(err, false);
      }
      return;
    }
    if (this.client === client && this.values.link_up) this.setStatus({ key: "connected", params: { name } });
  }

  /** The connected unit is of another kind than the device picked at the top: use that kind's spec
   *  and tell the page, so its [D] menu says the same. */
  private switchTo(deviceId: DeviceId, kind: string): void {
    this.deviceId = deviceId;
    this.lookup = serviceLookup(deviceId);
    this.switched = { kind, device: deviceId };
    this.applyLabels();
    this.options.onDevice?.(deviceId);
  }

  private disconnect(status: Key | null): void {
    this.epoch += 1;
    const client = this.client;
    this.client = null;
    if (client) void client.stop();
    this.values = emptyValues();
    this.setTimeFields = null;
    this.switched = null;
    this.options.onFollow(null);
    this.setStatus(status ? { key: status } : this.status?.key === "lostFinal" ? this.status : null);
    // after a session the browser may list the device it just used
    if (!this.disposed) void this.refreshOffer();
  }

  /** `known`: the attempt was a reconnect to a remembered device. */
  private fail(err: unknown, known: boolean): void {
    const failure: Failure = err instanceof LinkError ? err.failure : "unknown";
    // a chooser that found nothing (or was closed), or a reconnect that failed: the unit may be held
    // by an operating system that keeps it connected as a bluetooth input device
    this.hint = failure === "cancelled" || (known && failure !== "denied");
    this.setStatus({ key: `fail_${failure}` as Key, params: { reason: describe(err) } });
    void this.refreshOffer();
  }

  private follow(): void {
    this.options.onFollow(this.client && this.followBox.checked ? liveOverlay(this.values) : null);
  }

  // --- drawing

  private setStatus(status: Status): void {
    this.status = status;
    this.render();
  }

  private render(): void {
    if (this.disposed) return;
    const busy = this.choosing || this.status?.key === "connecting";
    const live = this.client !== null;
    this.perm.hidden = live;
    this.connectBtn.hidden = live;
    this.connectBtn.disabled = busy;
    const offered = this.offer !== null && !live;
    this.reconnectBtn.hidden = !offered;
    this.reconnectBtn.disabled = busy;
    this.reconnectNote.hidden = !offered;
    if (this.offer) {
      this.reconnectBtn.textContent = this.t("reconnect", { name: displayName(this.offer.name, this.kind()) });
    }
    this.disconnectBtn.hidden = !live;
    this.adapterLine.hidden = !this.noAdapter || live;
    this.statusLine.textContent = this.status ? this.t(this.status.key, this.status.params) : "";
    this.statusLine.dataset.state = this.status?.key ?? "";
    this.hintLine.hidden = !this.hint || live;
    this.specLine.hidden = !live;
    this.specLine.textContent = this.t("specUsed", { device: this.deviceId });
    this.switchLine.hidden = !live || this.switched === null;
    this.switchLine.textContent = this.switched
      ? this.t("switched", { kind: this.t(this.switched.kind === "ring" ? "kindRing" : "kindBand"), device: this.switched.device })
      : "";
    this.valuesBox.hidden = !live;
    this.followRow.hidden = !live;
    this.renderValues();
  }

  private renderValues(): void {
    this.drawText(this.fwLine, this.values.firmware, "fwRead", "fwVersion");
    this.drawText(this.hwLine, this.values.hardware, "hwRead", "hwVersion");
    if (this.valuesBox.hidden) return;
    const v = this.values;
    const n = (x: number | null, unit = "") => (x === null ? this.t("notRead") : `${x}${unit}`);
    const hr = !v.link_up ? "--" : v.worn === false ? this.t("notWorn") : v.heart_rate > 0 ? `${v.heart_rate} bpm` : this.t("measuring");
    const rows: [string, Key, string][] = [
      ["hr", "hr", hr],
      ["worn", "worn", v.worn === null ? this.t("notRead") : this.t(v.worn ? "yes" : "no")],
      ["steps", "steps", n(v.steps)],
      ["calories", "calories", n(v.calories, " kcal")],
      ["distance", "distance", n(v.distance, " m")],
      ["battery", "battery", n(v.battery, "%")],
      ["charging", "charging", v.battery === null ? this.t("notRead") : this.t(v.charging ? "yes" : "no")],
      ["link", "link", this.t(v.link_up ? "up" : "down")],
    ];
    // the rows are made once and their text updated in place, so a screen reader keeps its place
    for (const [id, key, text] of rows) {
      let row = this.rows.get(id);
      if (!row) {
        row = { dt: h("dt", {}), dd: h("dd", { "data-testid": `real-${id}` }) };
        this.rows.set(id, row);
        this.valuesBox.append(row.dt, row.dd);
      }
      const label = this.t(key);
      if (row.dt.textContent !== label) row.dt.textContent = label;
      if (row.dd.textContent !== text) row.dd.textContent = text;
    }
  }

  /** A neutral line for a version text that was read: only the version number, never the text. */
  private drawText(el: HTMLElement, read: TextRead | null, plain: Key, withVersion: Key): void {
    const live = this.client !== null && read !== null;
    el.hidden = !live;
    if (!live) return;
    const text = read.version ? this.t(withVersion, { version: read.version }) : this.t(plain);
    if (el.textContent !== text) el.textContent = text;
  }
}
