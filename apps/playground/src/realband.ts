// The "real band" panel of the playground (its own chunk, loaded when the toggle is first switched
// on). It sits next to the twin on the device side: what the page reads and where it goes, then the
// browser's own device chooser, then the band's values read through the SDK codec. The studio
// preview can follow them. Nothing leaves the browser: no server, no storage.
//
// Shown only where Web Bluetooth exists (desktop Chrome and Edge on a secure page); the CI tests put
// the twin behind a mocked navigator.bluetooth, so no radio is ever touched there.

import { DEVICES, displayName, type DeviceId } from "@moq1/sdk";
import type { Snapshot } from "@moq1/twin";
import { h } from "./dom.ts";
import type { Lang } from "./lang.ts";
import { RealBandClient, emptyValues, liveOverlay, type RealValues } from "./realband/client.ts";
import { rt, type Key } from "./realband/i18n.ts";
import { LinkError, WebBluetoothLink, describe, webBluetooth, type BluetoothLike, type Failure } from "./realband/link.ts";
import "./realband/realband.css";
import { scanOptions, serviceLookup } from "./realband/scan.ts";
import { createCodec, deviceSpec } from "./session.ts";

export interface RealBandOptions {
  lang: Lang;
  deviceId: string;
  /** Defaults to the browser's navigator.bluetooth. */
  bluetooth?: BluetoothLike;
  /** Values for the studio preview to lay over the twin's, or null to give it back to the twin. */
  onFollow(live: Partial<Snapshot> | null): void;
  /** The close button: the page switches the mode off. */
  onClose(): void;
}

export interface RealBandHandle {
  readonly el: HTMLElement;
  setLang(lang: Lang): void;
  /** Another device was picked at the top: a running connection is closed (its spec changed). */
  setDevice(deviceId: string): void;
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
  private status: Status = null;
  private epoch = 0;
  private disposed = false;
  private noAdapter = false;
  private choosing = false;
  private readonly rows = new Map<string, { dt: HTMLElement; dd: HTMLElement }>();
  private readonly relabel: (() => void)[] = [];

  private readonly perm = h("div", { class: "rb-perm", "data-testid": "real-permission" });
  private readonly allBox = h("input", { type: "checkbox", "data-testid": "real-all-devices" });
  private readonly connectBtn = h("button", { type: "button", class: "rb-connect", "data-testid": "real-connect" });
  private readonly disconnectBtn = h("button", { type: "button", hidden: true, "data-testid": "real-disconnect" });
  private readonly statusLine = h("p", { class: "rb-status", role: "status", "aria-live": "polite", "data-testid": "real-status" });
  private readonly adapterLine = h("p", { class: "rb-warn", hidden: true, "data-testid": "real-no-adapter" });
  private readonly specLine = h("p", { class: "rb-note", hidden: true, "data-testid": "real-spec" });
  private readonly valuesBox = h("dl", { class: "rb-values", role: "group", hidden: true, "data-testid": "real-values" });
  private readonly followBox = h("input", { type: "checkbox", checked: true, "data-testid": "real-follow" });
  private readonly followRow = h("div", { class: "rb-follow", hidden: true });

  constructor(
    root: HTMLElement,
    private readonly options: RealBandOptions,
  ) {
    this.lang = options.lang;
    this.deviceId = options.deviceId;
    this.bluetooth = options.bluetooth ?? webBluetooth();
    this.el = this.build();
    root.replaceChildren(this.el);
    this.applyLabels();
    this.render();
    void this.checkAdapter();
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
    if (this.client || this.status?.key === "connecting") this.disconnect(null);
    this.render();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disconnect(null);
    this.disposed = true;
    this.el.remove();
  }

  // --- words

  private t(key: Key, params?: Record<string, string | number>): string {
    return rt(this.lang, key, params);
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
    this.connectBtn.addEventListener("click", () => void this.connect());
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
    return h(
      "section",
      { class: "rb", "aria-labelledby": headingId, "data-testid": "real-band" },
      h("header", { class: "rb-head" }, this.lab(h("h2", { id: headingId }), "heading"), close),
      this.perm,
      this.adapterLine,
      h("div", { class: "rb-actions" }, this.connectBtn, this.disconnectBtn),
      this.statusLine,
      this.specLine,
      this.valuesBox,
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

  // --- connecting

  private async connect(): Promise<void> {
    if (this.client || this.choosing) return;
    const bluetooth = this.bluetooth;
    if (!bluetooth) {
      this.setStatus({ key: "fail_unsupported" });
      return;
    }
    const deviceId = this.deviceId as DeviceId;
    const epoch = ++this.epoch;
    // the chooser has to open inside this click: nothing is awaited before requestDevice
    const opening = WebBluetoothLink.open(bluetooth, scanOptions(deviceId, this.allBox.checked), serviceLookup(deviceId));
    // the button stays off until the browser's chooser is closed, even if the panel was reset meanwhile
    this.choosing = true;
    this.setStatus({ key: "connecting" });
    let link: WebBluetoothLink;
    try {
      link = await opening;
    } catch (err) {
      this.choosing = false;
      if (epoch === this.epoch) this.fail(err);
      else this.render();
      return;
    }
    this.choosing = false;
    if (epoch !== this.epoch || this.disposed) {
      link.close();
      this.render();
      return;
    }
    let client: RealBandClient;
    try {
      client = new RealBandClient(link, createCodec(deviceSpec(deviceId)));
    } catch (err) {
      link.close();
      this.fail(err);
      return;
    }
    this.client = client;
    // the friendly name (stand name map): the advertised name holds a model code and is never shown
    const name = link.name ? displayName(link.name, DEVICES[deviceId].category) : this.t("noName");
    client.on((ev) => {
      if (this.client !== client) return;
      if (ev.type === "values") {
        this.values = ev.values;
        // back after a drop
        if (ev.values.link_up && this.status?.key === "lost") this.setStatus({ key: "connected", params: { name } });
        this.renderValues();
        this.follow();
      } else if (ev.type === "down") {
        this.setStatus({ key: ev.final ? "lostFinal" : "lost", params: { reason: ev.reason } });
        if (ev.final) this.disconnect(null);
      }
    });
    this.setStatus({ key: "starting", params: { name } });
    try {
      await client.start();
    } catch (err) {
      if (this.client === client) {
        this.disconnect(null);
        this.fail(err);
      }
      return;
    }
    if (this.client === client && this.values.link_up) this.setStatus({ key: "connected", params: { name } });
  }

  private disconnect(status: Key | null): void {
    this.epoch += 1;
    const client = this.client;
    this.client = null;
    if (client) void client.stop();
    this.values = emptyValues();
    this.options.onFollow(null);
    this.setStatus(status ? { key: status } : this.status?.key === "lostFinal" ? this.status : null);
  }

  private fail(err: unknown): void {
    const failure: Failure = err instanceof LinkError ? err.failure : "unknown";
    this.setStatus({ key: `fail_${failure}` as Key, params: { reason: describe(err) } });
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
    this.disconnectBtn.hidden = !live;
    this.adapterLine.hidden = !this.noAdapter || live;
    this.statusLine.textContent = this.status ? this.t(this.status.key, this.status.params) : "";
    this.statusLine.dataset.state = this.status?.key ?? "";
    this.specLine.hidden = !live;
    this.specLine.textContent = this.t("specUsed", { device: this.deviceId });
    this.valuesBox.hidden = !live;
    this.followRow.hidden = !live;
    this.renderValues();
  }

  private renderValues(): void {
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
      ["firmware", "firmware", v.firmware ?? this.t("notRead")],
      ["hardware", "hardware", v.hardware ?? this.t("notRead")],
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
}
