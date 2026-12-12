// The left half of the Playground: the device view, live values, controls, faults, recordings and
// the decoded packet log. Everything reads from and writes to one TwinHost, the same one the app config
// preview on the right talks to over the spec's bytes, so a change here shows in the preview at once.

import type { HostEvent, Snapshot, TwinHost } from "@moq1/twin";
import type { DeviceStatusProps, Lang as WidgetLang, WidgetHandle } from "@moq1/widgets";
import { h } from "./dom.ts";
import type { Key } from "./i18n.ts";
import { LogBuffer, MAX_ROWS, toRow, type LogRow } from "./logrows.ts";
import { recordingClock, shownPosition } from "./recclock.ts";
import type { Session } from "./session.ts";
import { createDeviceView, type DeviceView, type ViewLabel, type ViewMode, type ViewState } from "./views/index.ts";

export type Translate = (key: Key, params?: Record<string, string | number>) => string;

export interface PanelOptions {
  session: Session;
  category: string;
  /** "auto" lets the view decide (WebGL, memory, phone). */
  mode: ViewMode | "auto";
  t: Translate;
  /** The language of the shared widgets ("pt-BR" for the page's "pt"). */
  widgetLang?: WidgetLang;
  /** Called with the mode actually shown, at start and after every change (also a fallback to 2D). */
  onMode?: (mode: ViewMode) => void;
  /** "what this device can do": the page opens the capability list. */
  onMatrix?: () => void;
}

/** How long the drawing shows a touch ripple or a vibration shake (page.css has the same length). */
const PULSE_MS = 700;

interface SliderDef {
  field: "heart_rate" | "hrv" | "spo2" | "battery" | "steps";
  label: Key;
  min: number;
  max: number;
  step: number;
}

/** The ranges are the page's choice for a usable slider; the twin refuses anything it cannot take. */
const SLIDERS: readonly SliderDef[] = [
  { field: "heart_rate", label: "sliderHr", min: 30, max: 200, step: 1 },
  { field: "hrv", label: "sliderHrv", min: 10, max: 200, step: 1 },
  { field: "spo2", label: "sliderSpo2", min: 80, max: 100, step: 1 },
  { field: "battery", label: "sliderBattery", min: 0, max: 100, step: 1 },
  { field: "steps", label: "sliderSteps", min: 0, max: 30000, step: 50 },
];

const TOGGLES: readonly { field: "worn" | "charging"; label: Key }[] = [
  { field: "worn", label: "worn" },
  { field: "charging", label: "charging" },
];

/** The faults of the local panel, with its default parameters (the twin fills in latency and
 *  packet loss itself; `mtu` has no default there, 23 is the Bluetooth LE minimum). */
const FAULTS: readonly { name: string; label: Key; params?: Record<string, number>; momentary?: boolean }[] = [
  { name: "latency", label: "fault_latency" },
  { name: "mtu", label: "fault_mtu", params: { mtu: 23 } },
  { name: "packet_loss", label: "fault_packet_loss" },
  { name: "disconnect", label: "fault_disconnect", momentary: true },
  { name: "low_battery", label: "fault_low_battery" },
  { name: "not_worn", label: "fault_not_worn" },
  { name: "charging", label: "fault_charging" },
];

const VALUES: readonly { id: string; label: Key; unit?: string }[] = [
  { id: "heart_rate", label: "hr", unit: "bpm" },
  { id: "hrv", label: "hrv" },
  { id: "spo2", label: "spo2", unit: "%" },
  { id: "steps", label: "steps" },
  { id: "battery", label: "battery", unit: "%" },
  { id: "worn", label: "worn" },
  { id: "charging", label: "charging" },
  { id: "link", label: "link" },
  { id: "sleep_stage", label: "sleepStage" },
  { id: "recording", label: "recording" },
];

const SPEEDS = [1, 10, 60];

export function viewState(s: Snapshot): ViewState {
  return {
    heart_rate: s.heart_rate,
    battery: s.battery,
    charging: s.charging,
    worn: s.worn,
    link_up: s.link_up,
    live: s.live,
    sleep_stage: s.sleep_stage,
  };
}

export class DevicePanel {
  private readonly host: TwinHost;
  private t: Translate;
  private snap: Snapshot;
  private readonly rows = new LogBuffer(MAX_ROWS);
  private readonly relabel: (() => void)[] = [];
  private view: DeviceView | null = null;
  private wanted: ViewMode | "auto";
  private disposed = false;
  private raf = 0;
  private stateDirty = true;
  /** Raw recording time of a looping recording at the last state event (see elapsedOfLoop). */
  private recElapsed: number | null = null;
  private logDirty = true;
  private paused = false;
  /** The recording names the select was last filled with (filled once per device). */
  private recNames = "";
  private findTimer: ReturnType<typeof setTimeout> | null = null;
  private touchTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly pulseTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly onEvent = (ev: HostEvent) => this.handle(ev);

  // elements
  private readonly viewBox = h("div", { class: "dp-view", "data-testid": "view" });
  /** The shared device-status tile; the wrapper carries the night theme of the dark page. */
  private statusTile: WidgetHandle<DeviceStatusProps> | null = null;
  private statusKey = "";
  private widgetLang: WidgetLang;
  private readonly statusBox = h("div", { class: "dp-status", "data-theme": "night", "data-testid": "device-status" });
  private readonly valueEls = new Map<string, HTMLElement>();
  private readonly sliders = new Map<string, { input: HTMLInputElement; out: HTMLOutputElement; held: HTMLElement }>();
  private readonly toggles = new Map<string, { input: HTMLInputElement; held: HTMLElement }>();
  private readonly faultBtns = new Map<string, HTMLButtonElement>();
  private readonly errEl = h("p", { class: "dp-err", role: "alert", "data-testid": "panel-error" });
  private readonly findEl = h("p", { class: "dp-find", role: "status", "data-testid": "find-device" });
  private readonly touchEl = h("p", { class: "dp-find", role: "status", "data-testid": "touch-seen" });
  private readonly matrixBtn = h("button", { type: "button", class: "dp-matrix-link", "data-testid": "matrix-open" });
  private readonly recSelect = h("select", { id: "dp-rec", "data-testid": "rec-select" });
  private readonly recSpeed = h("select", { id: "dp-speed", "data-testid": "rec-speed" });
  private readonly recLoop = h("input", { id: "dp-loop", type: "checkbox", "data-testid": "rec-loop" });
  private readonly recPlay = h("button", { type: "button", "data-testid": "rec-play" });
  private readonly recStop = h("button", { type: "button", "data-testid": "rec-stop" });
  private readonly recStatus = h("p", { class: "dp-note", "data-testid": "rec-status" });
  private readonly logBody = h("tbody", { "data-testid": "log-body" });
  private readonly logEmpty = h("p", { class: "dp-note", "data-testid": "log-empty" });
  private readonly pauseBtn = h("button", { type: "button", "data-testid": "log-pause" });
  private readonly clearBtn = h("button", { type: "button", "data-testid": "log-clear" });

  constructor(
    private readonly root: HTMLElement,
    private readonly opts: PanelOptions,
  ) {
    this.host = opts.session.host;
    this.t = opts.t;
    this.wanted = opts.mode;
    this.widgetLang = opts.widgetLang ?? "en";
    this.snap = this.host.snapshot();
    this.build();
    this.host.subscribe(this.onEvent);
    void this.mountView();
    void this.mountStatus();
    this.applyLabels();
    this.schedule();
  }

  /** The mode shown right now ("2d" until the first view exists). */
  get mode(): ViewMode {
    return this.view?.mode ?? "2d";
  }

  setT(t: Translate, widgetLang?: WidgetLang): void {
    this.t = t;
    if (widgetLang) {
      this.widgetLang = widgetLang;
      this.statusTile?.setLang(widgetLang);
    }
    this.applyLabels();
    this.view?.setLabels(this.viewLabels());
    this.stateDirty = true;
    this.logDirty = true;
    this.schedule();
  }

  async setMode(mode: ViewMode): Promise<void> {
    this.wanted = mode;
    await this.view?.setMode(mode);
    this.opts.onMode?.(this.mode);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.host.unsubscribe(this.onEvent);
    if (this.raf) cancelAnimationFrame(this.raf);
    if (this.findTimer) clearTimeout(this.findTimer);
    if (this.touchTimer) clearTimeout(this.touchTimer);
    for (const timer of this.pulseTimers.values()) clearTimeout(timer);
    this.view?.dispose();
    this.view = null;
    this.statusTile?.destroy();
    this.statusTile = null;
    this.root.replaceChildren();
  }

  // --- construction

  private lab(el: HTMLElement, key: Key, attr: "text" | "aria-label" | "title" = "text"): void {
    const apply = () => {
      const text = this.t(key);
      if (attr === "text") el.textContent = text;
      else el.setAttribute(attr, text);
    };
    this.relabel.push(apply);
  }

  private applyLabels(): void {
    for (const apply of this.relabel) apply();
    this.renderRecordingControls();
  }

  private viewLabels(): Partial<Record<ViewLabel, string>> {
    const t = this.t;
    return {
      charging: t("charging"),
      worn: t("worn"),
      not_worn: t("fault_not_worn"),
      link_up: `${t("link")} ${t("up")}`,
      link_down: `${t("link")} ${t("down")}`,
      battery: t("battery"),
      readout: t("deviceHeading"),
      side: t("sideAria"),
      front: t("sideFront"),
      back: t("sideBack"),
      front_aria: t("sideFrontAria"),
      back_aria: t("sideBackAria"),
      hint_3d: t("hint3d"),
      hint_2d: t("hint2d"),
    };
  }

  private async mountView(): Promise<void> {
    const view = await createDeviceView(this.viewBox, {
      deviceId: this.opts.session.deviceId,
      category: this.opts.category,
      mode: this.wanted,
      labels: this.viewLabels(),
    });
    if (this.disposed) {
      view.dispose();
      return;
    }
    this.view = view;
    view.update(viewState(this.snap));
    this.opts.onMode?.(view.mode);
  }

  private section(id: string, heading: Key, ...body: (Node | null)[]): HTMLElement {
    const title = h("h2", { id: `dp-h-${id}` });
    this.lab(title, heading);
    return h("section", { class: "dp-section", "aria-labelledby": `dp-h-${id}` }, title, ...body);
  }

  /** What the twin knows, for the shared status tile: its battery, whether it is worn, its link. */
  private statusProps(): DeviceStatusProps {
    const s = this.snap;
    return { battery: s.battery, charging: s.charging, worn: s.worn, link: s.link_up ? "connected" : "disconnected" };
  }

  /** The tile comes from its own chunk; it shows what the twin says now and follows it from then on. */
  private async mountStatus(): Promise<void> {
    let createDeviceStatus: typeof import("./status-tile.ts").createDeviceStatus;
    try {
      ({ createDeviceStatus } = await import("./status-tile.ts"));
    } catch {
      // the tile is extra: if its chunk cannot load (offline, a stale deploy) the panel works on
      // without it, and the values section still shows battery and worn
      return;
    }
    if (this.disposed) return;
    this.statusKey = JSON.stringify(this.statusProps());
    this.statusTile = createDeviceStatus(this.statusProps(), { lang: this.widgetLang });
    this.statusBox.replaceChildren(this.statusTile.el);
  }

  private build(): void {
    // values
    const values = h("div", { class: "dp-values", "data-testid": "values" });
    for (const v of VALUES) {
      const k = h("div", { class: "k" });
      this.lab(k, v.label);
      const val = h("span", { class: "v", "data-testid": `val-${v.id}` }, "-");
      this.valueEls.set(v.id, val);
      values.append(h("div", { class: "card", "data-id": v.id }, k, h("div", { class: "row" }, val, v.unit ? h("span", { class: "u" }, v.unit) : null)));
    }

    // sliders and toggles
    const controls = h("div", { class: "dp-controls" });
    for (const def of SLIDERS) {
      const id = `dp-s-${def.field}`;
      const label = h("label", { for: id });
      this.lab(label, def.label);
      const input = h("input", {
        id,
        type: "range",
        min: def.min,
        max: def.max,
        step: def.step,
        value: def.min,
        "data-testid": `slider-${def.field}`,
      });
      const out = h("output", { for: id, "data-testid": `out-${def.field}` });
      const held = h("small", { class: "held", hidden: true, "data-testid": `held-${def.field}` });
      this.lab(held, "held");
      input.addEventListener("input", () => this.setField(def.field, Number(input.value)));
      this.sliders.set(def.field, { input, out, held });
      controls.append(h("div", { class: "dp-slider" }, label, input, out, held));
    }
    const toggles = h("div", { class: "dp-toggles" });
    for (const def of TOGGLES) {
      const input = h("input", { type: "checkbox", "data-testid": `toggle-${def.field}` });
      const text = h("span", {});
      this.lab(text, def.label);
      const held = h("small", { class: "held", hidden: true, "data-testid": `held-${def.field}` });
      this.lab(held, "held");
      input.addEventListener("change", () => this.setField(def.field, input.checked));
      this.toggles.set(def.field, { input, held });
      toggles.append(h("label", { class: "dp-toggle" }, input, text, held));
    }
    const heldNote = h("p", { class: "dp-note dp-held-note" });
    this.lab(heldNote, "heldNote");

    // faults
    const faults = h("div", { class: "dp-btns", "data-testid": "faults" });
    for (const f of FAULTS) {
      const btn = h("button", {
        type: "button",
        "data-fault": f.name,
        "data-testid": `fault-${f.name}`,
        onclick: () => this.toggleFault(f),
      });
      this.lab(btn, f.label);
      this.faultBtns.set(f.name, btn);
      faults.append(btn);
    }
    const faultsNote = h("p", { class: "dp-note dp-faults-note" });
    this.lab(faultsNote, "faultsNote");

    // recording
    const recLabel = h("label", { for: "dp-rec" });
    this.lab(recLabel, "recPick");
    const speedLabel = h("label", { for: "dp-speed" });
    this.lab(speedLabel, "recSpeed");
    for (const s of SPEEDS) this.recSpeed.append(h("option", { value: s }, `${s}x`));
    this.recLoop.checked = true;
    const loopText = h("span", {});
    this.lab(loopText, "recLoop");
    this.lab(this.recPlay, "recPlay");
    this.lab(this.recStop, "recStop");
    // The recording, speed and loop controls are the visitor's choice for the next [play]: the twin
    // never writes them back (the running recording shows its own name in the status line).
    this.recPlay.addEventListener("click", () => this.playSelected());
    this.recStop.addEventListener("click", () => this.run(() => this.host.play(null)));
    const recRow = h(
      "div",
      { class: "dp-rec" },
      recLabel,
      this.recSelect,
      speedLabel,
      this.recSpeed,
      h("label", { class: "dp-toggle" }, this.recLoop, loopText),
      this.recPlay,
      this.recStop,
    );

    // packet log
    const note = h("p", { class: "dp-note" });
    this.relabel.push(() => {
      note.textContent = this.t("logNote", { n: MAX_ROWS });
    });
    this.lab(this.logEmpty, "logEmpty");
    this.lab(this.clearBtn, "logClear");
    this.relabel.push(() => {
      this.pauseBtn.textContent = this.t(this.paused ? "logResume" : "logPause");
    });
    this.pauseBtn.addEventListener("click", () => {
      this.paused = !this.paused;
      this.pauseBtn.setAttribute("aria-pressed", String(this.paused));
      this.pauseBtn.textContent = this.t(this.paused ? "logResume" : "logPause");
      this.logDirty = true;
      this.schedule();
    });
    this.clearBtn.addEventListener("click", () => {
      this.rows.clear();
      this.logDirty = true;
      this.schedule();
    });
    const head = h("tr", {});
    for (const [key, cls] of [
      ["colTime", ""],
      ["colDir", ""],
      ["colChar", ""],
      ["colHex", "hex"],
      ["colCommand", ""],
      ["colDecoded", ""],
    ] as const) {
      const th = h("th", { scope: "col", class: cls });
      this.lab(th, key);
      head.append(th);
    }
    const logRegion = h(
      "div",
      { class: "dp-logwrap", role: "region", tabindex: 0, "data-testid": "log" },
      h("table", {}, h("thead", {}, head), this.logBody),
    );
    this.lab(logRegion, "logRegion", "aria-label");

    this.lab(this.matrixBtn, "matrixLink");
    this.matrixBtn.addEventListener("click", () => this.opts.onMatrix?.());

    // the one line that says where the "in" packets come from: the app config preview (applink.ts)
    const appNote = h("p", { class: "dp-note dp-app-note", "data-testid": "log-app-note" });
    this.lab(appNote, "logApp");

    // two columns (page.css puts them side by side when the pane is wide enough): what the device is,
    // and what the visitor does to it
    this.root.replaceChildren(
      h(
        "div",
        { class: "dp-col dp-col-look" },
        this.section("device", "deviceHeading", this.viewBox, this.statusBox, this.findEl, this.touchEl, this.opts.onMatrix ? this.matrixBtn : null),
        this.section("values", "valuesHeading", values),
      ),
      h(
        "div",
        { class: "dp-col dp-col-do" },
        this.section("controls", "controlsHeading", controls, toggles, heldNote, this.errEl),
        this.section("faults", "faultsHeading", faults, faultsNote),
        this.section("rec", "recHeading", recRow, this.recStatus),
        this.section(
          "log",
          "logHeading",
          appNote,
          h("div", { class: "dp-log-bar" }, note, h("div", { class: "dp-btns" }, this.pauseBtn, this.clearBtn)),
          logRegion,
          this.logEmpty,
        ),
      ),
    );
  }

  // --- actions

  /** Run a twin action; a refusal is shown in words instead of thrown. */
  private run(action: () => void): void {
    this.errEl.textContent = "";
    try {
      action();
    } catch (e) {
      this.errEl.textContent = this.t("twinRefused", { message: e instanceof Error ? e.message : String(e) });
    }
  }

  private setField(field: string, value: number | boolean): void {
    this.run(() => {
      // A value set by hand ends a recording: otherwise the recording would overwrite it.
      if (this.snap.recording) this.host.play(null);
      this.host.setField(field, value);
    });
  }

  private toggleFault(f: (typeof FAULTS)[number]): void {
    const on = f.momentary ? true : !this.snap.faults.includes(f.name);
    this.run(() => this.host.fault(f.name, on, on ? f.params : undefined));
  }

  private playSelected(): void {
    const name = this.recSelect.value;
    if (!name) return;
    this.run(() => this.host.play(name, Number(this.recSpeed.value), this.recLoop.checked));
  }

  // --- events and drawing

  private handle(ev: HostEvent): void {
    if (this.disposed) return;
    if (ev.type === "state") {
      this.snap = ev;
      this.recElapsed = this.elapsedOfLoop();
      this.stateDirty = true;
    } else if (ev.type === "log") {
      this.rows.push(toRow(ev.record, this.opts.session.confidenceOf));
      this.logDirty = true;
    } else if (ev.type === "event" && ev.kind === "find_device") {
      this.findEl.textContent = this.t("findDevice");
      if (this.findTimer) clearTimeout(this.findTimer);
      this.findTimer = setTimeout(() => {
        this.findEl.textContent = "";
      }, 5000);
      this.pulse("vibrate");
    } else if (ev.type === "event" && ev.kind === "touch") {
      const gesture = String(ev.detail.gesture ?? "");
      const word = gesture === "single" || gesture === "double" || gesture === "long_press" ? this.t(`touch_${gesture}`) : gesture;
      this.touchEl.textContent = this.t("touchSeen", { gesture: word });
      if (this.touchTimer) clearTimeout(this.touchTimer);
      this.touchTimer = setTimeout(() => {
        this.touchEl.textContent = "";
      }, 3000);
      this.pulse("touch");
    }
    this.schedule();
  }

  /** A short ripple (a touch) or shake (a vibration) on the drawing: a class page.css animates. */
  private pulse(kind: "touch" | "vibrate"): void {
    const cls = `dp-pulse-${kind}`;
    this.viewBox.classList.remove(cls);
    void this.viewBox.offsetWidth; // restart the animation on a quick second pulse
    this.viewBox.classList.add(cls);
    this.viewBox.dataset[kind === "touch" ? "touched" : "vibrating"] = "true";
    const old = this.pulseTimers.get(kind);
    if (old) clearTimeout(old);
    this.pulseTimers.set(
      kind,
      setTimeout(() => {
        this.viewBox.classList.remove(cls);
        delete this.viewBox.dataset[kind === "touch" ? "touched" : "vibrating"];
      }, PULSE_MS),
    );
  }

  /** At most one draw per animation frame. */
  private schedule(): void {
    if (this.raf || this.disposed) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      if (this.disposed) return;
      if (this.stateDirty) {
        this.stateDirty = false;
        this.renderState();
      }
      if (this.logDirty && !this.paused) {
        this.logDirty = false;
        this.renderLog();
      }
    });
  }

  /** Recording time since the start of a looping recording (not wrapped), or null when it does not loop. */
  private elapsedOfLoop(): number | null {
    const p = this.host.player;
    if (!p || !p.loop || p.startedAt === null) return null;
    return (this.host.now() - p.startedAt) * p.speed;
  }

  /** "resting 0:53/30:00"; a looping recording shows its position inside the current pass. */
  private recText(r: NonNullable<Snapshot["recording"]>): string {
    const loop = this.host.player?.loop ?? false;
    return recordingClock({ ...r, position_s: shownPosition(r, loop, this.recElapsed) });
  }

  private yesNo(b: boolean): string {
    return this.t(b ? "yes" : "no");
  }

  private renderState(): void {
    const s = this.snap;
    this.view?.update(viewState(s));
    // the tile redraws on every update, so it is only told when something it shows changed
    const status = this.statusProps();
    const statusKey = JSON.stringify(status);
    if (statusKey !== this.statusKey) {
      this.statusKey = statusKey;
      this.statusTile?.update(status);
    }
    const rec = s.recording;
    const text: Record<string, string> = {
      heart_rate: String(s.heart_rate),
      hrv: String(s.hrv),
      spo2: String(s.spo2),
      steps: String(s.steps),
      battery: String(s.battery),
      worn: this.yesNo(s.worn),
      charging: this.yesNo(s.charging),
      link: this.t(s.link_up ? "up" : "down"),
      sleep_stage: s.sleep_stage ?? "-",
      recording: rec ? this.recText(rec) : this.t("none"),
    };
    for (const [id, el] of this.valueEls) {
      el.textContent = text[id] ?? "-";
      el.title = el.textContent; // full text on hover when a long value is cut with an ellipsis
    }
    this.valueEls.get("link")?.setAttribute("data-link", s.link_up ? "up" : "down");

    for (const [field, { input, out, held }] of this.sliders) {
      const locked = s.locked.includes(field);
      const value = (s as unknown as Record<string, number>)[field] as number;
      input.disabled = locked;
      input.toggleAttribute("data-locked", locked);
      held.hidden = !locked;
      if (document.activeElement !== input) input.value = String(value);
      out.textContent = String(value);
    }
    for (const [field, { input, held }] of this.toggles) {
      const locked = s.locked.includes(field);
      input.disabled = locked;
      input.toggleAttribute("data-locked", locked);
      held.hidden = !locked;
      input.checked = (s as unknown as Record<string, boolean>)[field] as boolean;
    }
    for (const f of FAULTS) {
      const btn = this.faultBtns.get(f.name);
      if (!btn || f.momentary) continue;
      const on = s.faults.includes(f.name);
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", String(on));
    }
    this.renderRecordingControls();
  }

  private renderRecordingControls(): void {
    const s = this.snap;
    const names = s.recordings;
    // Root cause of the picker jumping back (a reported bug, 2026-12-09): this used to copy the running
    // recording's name into the select on every twin tick. Now the options are filled only when the
    // list itself changes, and the initial choice mirrors what the session started (resting, 1x,
    // looped); after that only the visitor changes the select, the speed and the loop box.
    const key = names.join("\n");
    if (key !== this.recNames) {
      const current = this.recSelect.value;
      this.recNames = key;
      this.recSelect.replaceChildren(...names.map((n) => h("option", { value: n }, n)));
      const initial = names.includes(current) ? current : (s.recording?.name ?? names[0] ?? "");
      if (initial) this.recSelect.value = initial;
    }
    const none = names.length === 0;
    this.recSelect.disabled = none;
    this.recPlay.disabled = none;
    this.recStop.disabled = none || s.recording === null;
    const r = s.recording;
    this.recStatus.textContent = none
      ? this.t("recNoneAvailable")
      : r
        ? this.t(r.finished ? "recFinished" : "recPlaying", { rec: this.recText(r) })
        : this.t("recNone");
  }

  private renderLog(): void {
    const frag = document.createDocumentFragment();
    for (const row of this.rows.rows) frag.append(this.rowEl(row));
    this.logBody.replaceChildren(frag);
    this.logEmpty.hidden = this.rows.rows.length > 0;
  }

  private rowEl(row: LogRow): HTMLTableRowElement {
    const tags: HTMLElement[] = row.unknown.map((name) =>
      h("span", { class: "tag unknown", title: this.t("tagUnknownTitle"), "data-testid": "tag-unknown" }, `unknown:${name}`),
    );
    if (row.confidence) {
      tags.push(
        h(
          "span",
          { class: "tag conf", "data-confidence": row.confidence, title: this.t("tagConfTitle"), "data-testid": "tag-confidence" },
          row.confidence,
        ),
      );
    }
    const decoded = h("td", {}, ...tags, row.summary, row.note ? `  [${row.note}]` : null);
    return h(
      "tr",
      { class: `dir-${row.dir}${row.ignored ? " ignored" : ""}`, "data-testid": "log-row" },
      h("td", {}, row.time),
      h("td", { class: "dir" }, row.dir),
      h("td", {}, row.char),
      h("td", { class: "hex" }, row.hex),
      h("td", {}, row.command ? (row.kind ? `${row.command} (${row.kind})` : row.command) : ""),
      decoded,
    );
  }
}
