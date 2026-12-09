// The studio: the "build your app" view of the app side of the Playground. Left, two tabs (features
// and style); centre, a live preview of the app built from the shared widgets and fed by the twin
// already in the page; footer, the platform frames and the country picker; top, the template picker
// (apps/templates/, see studio/templates.ts), "play sample" and "start building", which opens the
// panel of studio/build.ts (download, open, share, save, agent prompt, CLI command).
//
// This file is loaded on demand (its own chunk, budgeted in scripts/check-size.mjs), so the page shell
// and the demo path do not carry it. Every choice lives in the URL fragment (studio/state.ts); the
// logo stays in memory. Nothing is sent anywhere.
//
// The preview reads the twin's state directly (snapshot, sleep log, step days); it does not speak the
// protocol. The app in the "app" view is the one that talks to the twin over the spec's bytes.

import "../../../design/generated/tokens.css";
import "../../../design/generated/fonts/fonts.css";
import "../../shared/widgets/src/widgets.css";
import "./studio/studio.css";

import type { Snapshot, TwinHost } from "@moq1/twin";
import {
  createAlerts,
  createGoalProgress,
  createHeartRate,
  createHistoryList,
  createSleepChart,
  createStepsRing,
  createWorkoutCard,
  icon,
  type AlertItem,
  type HistoryItem,
  type Lang as WidgetLang,
  type WidgetHandle,
  type WorkoutCardProps,
} from "@moq1/widgets";
import { CAPABILITIES } from "../../../sdk/ts/src/generated/capabilities.ts";
import { DEVICE_IDS, type DeviceId } from "../../../sdk/ts/src/generated/devices.ts";
import { h } from "./dom.ts";
import { htmlLang, type Lang } from "./lang.ts";
import { BuildPanel } from "./studio/build.ts";
import { fromConfig } from "./studio/config.ts";
import { STEP_GOAL, cardProps, freshCardState, mountCard, type CardCtx, type Mounted } from "./studio/cards.ts";
import { COMPLIANCE_BASE, COUNTRIES, COUNTRY_IDS, countryFor, regionFor } from "./studio/countries.ts";
import { st, type Key } from "./studio/i18n.ts";
import {
  BACKGROUNDS,
  CORNERS,
  FONTS,
  MODULE_IDS,
  NAME_MAX,
  PANEL_TABS,
  PLATFORMS,
  TEMPLATES,
  THEMES,
  countryList,
  formatState,
  parseState,
  pickCountry,
  supportedModules,
  templateState,
  textOn,
  wantsStudio,
  type ModuleId,
  type PanelTab,
  type StudioState,
  type Template,
} from "./studio/state.ts";
import { templateDef, type TemplateLang } from "./studio/templates.ts";

export interface StudioSession {
  host: TwinHost;
  deviceId: string;
}

export interface StudioHandle {
  readonly el: HTMLElement;
  setLang(lang: Lang): void;
  setSession(session: StudioSession | null): void;
  /** Values from the real band laid over the twin's (heart rate, steps, battery, link...), or null
   *  to follow the twin again. Sleep, history and recordings stay the twin's. */
  setLive(live: Partial<Snapshot> | null): void;
  /** Show the studio and put its state in the address. */
  open(): void;
  /** Hide it; the state is kept in memory for the next open, the fragment is cleared by the page. */
  close(): void;
  dispose(): void;
}

const LOGO_MAX_BYTES = 2 * 1024 * 1024;
const CORNER_RADII: Record<string, [string, string, string]> = {
  sharp: ["2px", "4px", "6px"],
  round: ["10px", "18px", "26px"],
};
const SYSTEM_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const RADIUS_TOKENS = ["--moq-radius-sm", "--moq-radius-md", "--moq-radius-lg"] as const;
const MODULE_ICONS: Record<ModuleId, Parameters<typeof icon>[0]> = {
  hr: "heartbeat",
  steps: "footprints",
  sleep: "moon-stars",
  workouts: "person-simple-run",
  history: "clock-counter-clockwise",
  goals: "target",
  alerts: "bell",
  integrations: "globe",
  streak: "fire",
  team: "trophy",
  checkin: "calendar-check",
  device: "watch",
  zones: "lightning",
  clients: "users-three",
  minutes: "sun",
  class: "hand-waving",
  routine: "moon",
  weekly: "list",
  breathing: "wave-sine",
  consent: "check-circle",
  sessions: "play",
  export: "browser",
};

interface Workout {
  state: WorkoutCardProps["state"];
  startedAt: number;
  elapsedS: number;
  sum: number;
  count: number;
  max: number | null;
}

let uid = 0;

export function createStudio(root: HTMLElement, opts: { lang: Lang; session: StudioSession | null }): StudioHandle {
  return new Studio(root, opts.lang, opts.session);
}

class Studio implements StudioHandle {
  readonly el: HTMLElement;
  private lang: Lang;
  private session: StudioSession | null;
  private state: StudioState;
  private supported = new Set<ModuleId>(MODULE_IDS);
  private readonly mounted = new Map<ModuleId, Mounted>();
  private readonly relabel: (() => void)[] = [];
  private snap: Snapshot | null = null;
  private raf = 0;
  private logoUrl: string | null = null;
  private workout: Workout = { state: "idle", startedAt: 0, elapsedS: 0, sum: 0, count: 0, max: null };
  private disposed = false;
  private readonly id = `st${++uid}`;
  /** what the template cards keep (consent, joined, ticks); mutated in place, never replaced */
  private readonly cardState = freshCardState();
  private readonly ctx: CardCtx = {
    at: (key, p) => this.at(key, p),
    host: () => this.session?.host ?? null,
    snap: () => this.view(),
    locale: () => this.locale(),
    maxHr: () => templateDef(this.state.template)?.brand.workout?.maxHr ?? 190,
    consentGates: () => this.state.modules.includes("consent"),
    state: this.cardState,
    refresh: () => this.tick(true),
    play: (rec, speed) => {
      if (this.playRecording(rec, speed, false)) this.say("samplePlaying", { rec, speed });
    },
  };
  private readonly onEvent = (ev: { type: string }) => {
    if (ev.type !== "state") return;
    this.snap = ev as Snapshot;
    this.schedule();
  };
  private readonly onHash = () => {
    if (this.el.hidden || !wantsStudio(location.hash)) return;
    const before = this.state.template;
    this.state = parseState(location.hash, COUNTRY_IDS);
    if (this.state.template !== before) Object.assign(this.cardState, freshCardState());
    this.syncControls();
    this.render();
  };

  // elements
  private readonly msg = h("p", { class: "st-msg", role: "status", "data-testid": "st-message" });
  private readonly tabBtns = new Map<PanelTab, HTMLButtonElement>();
  private readonly tabPanels = new Map<PanelTab, HTMLElement>();
  private readonly modInputs = new Map<ModuleId, { input: HTMLInputElement; note: HTMLElement; row: HTMLElement }>();
  private readonly radios = new Map<string, HTMLInputElement>();
  private readonly brandInput = h("input", { type: "color", id: `${this.id}-brand`, "data-testid": "st-brand" });
  private readonly accentInput = h("input", { type: "color", id: `${this.id}-accent`, "data-testid": "st-accent" });
  private readonly brandReset = h("button", { type: "button", "data-testid": "st-brand-reset" });
  private readonly accentReset = h("button", { type: "button", "data-testid": "st-accent-reset" });
  private readonly fontSelect = h("select", { id: `${this.id}-font`, "data-testid": "st-font" });
  private readonly nameInput = h("input", {
    type: "text",
    id: `${this.id}-name`,
    maxlength: NAME_MAX,
    autocomplete: "off",
    spellcheck: "false",
    "data-testid": "st-name",
  });
  private readonly logoInput = h("input", {
    type: "file",
    id: `${this.id}-logo`,
    accept: "image/png,image/jpeg,image/webp,image/svg+xml",
    "data-testid": "st-logo",
  });
  private readonly logoRemove = h("button", { type: "button", "data-testid": "st-logo-remove", hidden: true });
  private readonly countrySelect = h("select", { id: `${this.id}-country`, "data-testid": "st-country" });
  private readonly formatsLine = h("p", { class: "st-formats", "data-testid": "st-formats" });
  private readonly compliance = h("div", { class: "st-compliance", "data-testid": "st-compliance" });
  private readonly frame = h("div", { class: "st-frame", "data-testid": "st-frame" });
  private readonly frameTime = h("span", { class: "st-time", "aria-hidden": "true" });
  private readonly app = h("div", { class: "st-app", role: "region", tabindex: 0, "data-testid": "st-app" });
  private readonly appLogo = h("img", { class: "st-logo", alt: "", hidden: true, "data-testid": "st-app-logo" });
  private readonly appMark = h("span", { class: "st-mark", "aria-hidden": "true" });
  private readonly appName = h("span", { class: "st-app-name", "data-testid": "st-app-name" });
  private readonly appToday = h("p", { class: "st-today", "data-testid": "st-today" });
  private readonly liveNote = h("p", { class: "st-live-note", hidden: true, "data-testid": "st-live-note" });
  private live: Partial<Snapshot> | null = null;
  private readonly appBody = h("div", { class: "st-modules", "data-testid": "st-modules" });
  private readonly appEmpty = h("p", { class: "st-empty", "data-testid": "st-empty" });
  private readonly templateName = h("strong", { "data-testid": "st-template" });
  private readonly templateSummary = h("p", { class: "st-tpl-summary", "data-testid": "st-template-summary" });
  private readonly picker = h("div", { class: "st-picker", hidden: true, "data-testid": "st-picker" });
  private readonly changeTpl = h("button", {
    type: "button",
    "aria-expanded": "false",
    "data-testid": "st-change-template",
  });
  private readonly playBtn = h("button", { type: "button", "data-testid": "st-play" });
  private readonly startBtn = h("button", {
    type: "button",
    class: "st-start",
    "aria-expanded": "false",
    "data-testid": "st-start",
  });
  private readonly alsoLine = h("p", { class: "st-formats", hidden: true, "data-testid": "st-also" });
  private buildPanel!: BuildPanel;

  constructor(
    private readonly root: HTMLElement,
    lang: Lang,
    session: StudioSession | null,
  ) {
    this.lang = lang;
    this.session = null;
    this.state = parseState(location.hash, COUNTRY_IDS);
    this.el = this.build();
    this.el.hidden = true;
    root.append(this.el);
    this.applyLabels();
    this.setSession(session);
    window.addEventListener("hashchange", this.onHash);
  }

  // --- the handle

  setLang(lang: Lang): void {
    this.lang = lang;
    this.applyLabels();
    this.render();
  }

  setSession(session: StudioSession | null): void {
    this.session?.host.unsubscribe(this.onEvent);
    this.session = session;
    this.snap = null;
    this.workout = { state: "idle", startedAt: 0, elapsedS: 0, sum: 0, count: 0, max: null };
    if (session) {
      const caps = CAPABILITIES[session.deviceId as DeviceId];
      this.supported = caps ? supportedModules(caps) : new Set();
      this.snap = session.host.snapshot();
      session.host.subscribe(this.onEvent);
    }
    this.syncControls();
    this.render();
  }

  open(): void {
    this.el.hidden = false;
    // a link wins over what was picked before; with no studio fragment, the last choices come back
    if (wantsStudio(location.hash)) {
      this.state = parseState(location.hash, COUNTRY_IDS);
    }
    this.writeHash();
    this.render();
  }

  close(): void {
    this.el.hidden = true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.removeEventListener("hashchange", this.onHash);
    this.session?.host.unsubscribe(this.onEvent);
    if (this.raf) cancelAnimationFrame(this.raf);
    for (const m of this.mounted.values()) m.destroy();
    this.mounted.clear();
    if (this.logoUrl) URL.revokeObjectURL(this.logoUrl);
    this.el.remove();
  }

  // --- words

  setLive(live: Partial<Snapshot> | null): void {
    this.live = live;
    this.liveNote.hidden = !live;
    if (this.el.hidden) return;
    if (live) this.schedule();
    else this.tick(true);
  }

  /** The twin's last state, with the real band's values over it while the preview follows the band. */
  private view(): Snapshot | null {
    const base = this.snap ?? this.session?.host.snapshot() ?? null;
    return base && this.live ? { ...base, ...this.live } : base;
  }

  private t(key: Key, p?: Record<string, string | number>): string {
    return st(this.lang, key, p);
  }

  /** The preview's language: the chosen country's, or the page's when no country is chosen. */
  private appLang(): Lang {
    return countryFor(this.state.country)?.lang ?? this.lang;
  }

  private at(key: Key, p?: Record<string, string | number>): string {
    return st(this.appLang(), key, p);
  }

  private locale(): string {
    return countryFor(this.state.country)?.locale ?? htmlLang(this.lang);
  }

  private lab(el: HTMLElement, key: Key, attr: "text" | "aria-label" = "text"): HTMLElement {
    const apply = () => {
      if (attr === "text") el.textContent = this.t(key);
      else el.setAttribute(attr, this.t(key));
    };
    this.relabel.push(apply);
    return el;
  }

  private applyLabels(): void {
    for (const apply of this.relabel) apply();
    this.fillCountries();
    this.fillPicker();
  }

  /** A template's own words (title, summary, app name) in a language; the starter's come from the tables. */
  private tplText(t: Template, field: "title" | "summary" | "appName", lang: Lang): string {
    const def = t === "starter" ? undefined : templateDef(t);
    if (def) return def[field][htmlLang(lang) as TemplateLang] ?? def[field].en;
    if (field === "title") return st(lang, "template_starter");
    if (field === "summary") return st(lang, "starterSummary");
    return st(lang, "defaultName");
  }

  // --- templates

  private fillPicker(): void {
    const items = TEMPLATES.map((t) => {
      const def = t === "starter" ? undefined : templateDef(t);
      const devices = (def?.devices ?? []).map((d) => this.t(d.startsWith("ring") ? "device_ring" : "device_band"));
      const btn = h(
        "button",
        {
          type: "button",
          class: "st-tpl-card",
          "data-template": t,
          "data-testid": `st-tpl-${t}`,
          "aria-pressed": String(t === this.state.template),
          onclick: () => this.applyTemplate(t),
        },
        h("strong", {}, this.tplText(t, "title", this.lang)),
        h("span", {}, this.tplText(t, "summary", this.lang)),
        devices.length ? h("small", {}, this.t("templateRuns", { devices: devices.join(", ") })) : null,
        def?.minors ? h("small", { class: "st-tpl-minors" }, this.t("templateMinors")) : null,
      );
      return btn;
    });
    this.picker.replaceChildren(...items);
  }

  private togglePicker(open: boolean): void {
    this.picker.hidden = !open;
    this.changeTpl.setAttribute("aria-expanded", String(open));
    if (open) {
      this.fillPicker();
      (this.picker.querySelector('[aria-pressed="true"]') as HTMLElement | null)?.focus();
    }
  }

  /**
   * Load a template: its modules and its look replace the current ones; the app name, the platform,
   * the country and the open tab stay the builder's. Its sample recording starts on the twin, so the preview
   * reacts at once.
   */
  private applyTemplate(t: Template): void {
    const keep = this.state;
    this.state = {
      ...templateState(t),
      name: keep.name,
      platform: keep.platform,
      country: keep.country,
      more: keep.more,
      tab: keep.tab,
    };
    Object.assign(this.cardState, freshCardState());
    this.togglePicker(false);
    this.changeTpl.focus();
    this.render();
    this.writeHash();
    if (t === "starter") this.msg.textContent = "";
    else if (this.playSample()) this.say("templateLoaded", { name: this.tplText(t, "title", this.lang) });
  }

  /** Play the template's sample for the device in the page (the ring falls back to its own list). */
  private playSample(): boolean {
    const def = this.state.template === "starter" ? undefined : templateDef(this.state.template);
    if (!def) {
      this.say("sampleNone");
      return false;
    }
    const session = this.session;
    if (!session) {
      this.say("sampleUnavailable"); // between two devices, or the twin is still loading
      return false;
    }
    const have = session.host.snapshot().recordings;
    const sample = def.samples[session.deviceId];
    const pick = sample && have.includes(sample.recording) ? sample : have.includes("resting") ? { recording: "resting", speed: 1 } : null;
    if (!pick || !this.playRecording(pick.recording, pick.speed, true)) {
      this.say("sampleUnavailable");
      return false;
    }
    this.say("samplePlaying", { rec: pick.recording, speed: pick.speed });
    return true;
  }

  private playRecording(name: string, speed: number, loop: boolean): boolean {
    try {
      this.session?.host.play(name, speed, loop);
      return this.session !== null;
    } catch {
      return false;
    }
  }

  // --- construction

  private build(): HTMLElement {
    const heading = this.lab(h("h2", { id: `${this.id}-h`, class: "st-heading" }), "studioHeading");

    // top: the template picker, play sample, copy link and start building (placeholder)
    const changeTpl = this.lab(this.changeTpl, "changeTemplate");
    this.picker.id = `${this.id}-picker`;
    this.lab(this.picker, "templatePickAria", "aria-label");
    this.picker.setAttribute("role", "group");
    changeTpl.setAttribute("aria-controls", this.picker.id);
    changeTpl.addEventListener("click", () => this.togglePicker(this.picker.hidden === true));
    changeTpl.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || this.picker.hidden) return;
      e.stopPropagation();
      this.togglePicker(false);
    });
    this.picker.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      this.togglePicker(false);
      this.changeTpl.focus();
    });
    this.lab(this.playBtn, "playSample");
    this.playBtn.addEventListener("click", () => this.playSample());
    const start = this.lab(this.startBtn, "startBuilding");
    this.buildPanel = new BuildPanel(
      {
        t: (key, p) => this.t(key, p),
        lang: () => this.lang,
        state: () => this.state,
        deviceId: () => this.deviceId(),
        defaultName: () => this.state.name || this.tplText(this.state.template, "title", this.lang),
        say: (key, p) => this.say(key, p),
        copyLink: () => this.copyLink(),
        apply: (json, label) => this.applyConfig(json, label),
        valid: (json) => fromConfig(json, DEVICE_IDS).ok,
      },
      this.id,
    );
    start.setAttribute("aria-controls", this.buildPanel.el.id);
    start.addEventListener("click", () => this.toggleBuild(this.buildPanel.el.hidden === true));
    start.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || this.buildPanel.el.hidden) return;
      e.stopPropagation();
      this.toggleBuild(false);
    });
    this.buildPanel.el.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      this.toggleBuild(false);
      this.startBtn.focus();
    });
    const copy = this.lab(
      h("button", { type: "button", "data-testid": "st-copy", onclick: () => void this.copyLink() }),
      "copyLink",
    );
    const tplLabel = this.lab(h("span", {}), "templateLabel");
    const top = h(
      "div",
      { class: "st-top" },
      h("div", { class: "st-tpl" }, tplLabel, " ", this.templateName, " ", changeTpl),
      h("div", { class: "st-actions" }, this.playBtn, copy, start),
    );
    const intro = this.lab(h("p", { class: "st-intro" }), "studioIntro");

    // left panel: tabs
    const tablist = h("div", { class: "st-tabs", role: "tablist" });
    this.lab(tablist, "panelAria", "aria-label");
    for (const tab of PANEL_TABS) {
      const btn = h("button", {
        type: "button",
        role: "tab",
        id: `${this.id}-tab-${tab}`,
        "aria-controls": `${this.id}-panel-${tab}`,
        "data-testid": `st-tab-${tab}`,
        onclick: () => this.pickTab(tab),
      });
      btn.addEventListener("keydown", (e) => this.tabKey(e));
      this.lab(btn, tab === "features" ? "tabFeatures" : "tabStyle");
      this.tabBtns.set(tab, btn);
      tablist.append(btn);
    }
    const features = this.buildFeatures();
    const style = this.buildStyle();
    this.tabPanels.set("features", features);
    this.tabPanels.set("style", style);
    const panel = h("div", { class: "st-panel", "data-testid": "st-panel" }, tablist, features, style);

    // centre: the preview in its frame
    const badge = this.lab(h("span", { class: "st-badge", "data-testid": "st-badge" }), "previewBadge");
    this.lab(this.app, "previewAria", "aria-label");
    const appBar = h("header", { class: "st-app-bar" }, this.appMark, this.appLogo, this.appName);
    this.appMark.append(icon("heartbeat", { size: 18 }));
    this.app.append(appBar, this.lab(this.liveNote, "liveReal"), this.appToday, this.appBody, this.appEmpty);
    const chrome = h(
      "div",
      { class: "st-chrome", "aria-hidden": "true" },
      h("span", { class: "st-dots" }, h("i", {}), h("i", {}), h("i", {})),
      h("span", { class: "st-url" }, "your-app.example"),
      this.frameTime,
      h("span", { class: "st-island" }),
    );
    this.frame.append(badge, chrome, this.app, h("span", { class: "st-homebar", "aria-hidden": "true" }));
    const note = this.lab(h("p", { class: "st-note" }), "previewNote");
    const stage = h("div", { class: "st-stage" }, this.frame, note);

    // footer: platform and country
    const platforms = this.radioGroup("platform", "platformLabel", PLATFORMS, (v) => `pf_${v}` as Key, (v) => {
      this.state.platform = v;
      this.changed();
    });
    const countryLabel = this.lab(h("label", { for: this.countrySelect.id }), "countryLabel");
    this.countrySelect.addEventListener("change", () => {
      Object.assign(this.state, pickCountry(this.state, this.countrySelect.value));
      this.changed();
    });
    const foot = h(
      "div",
      { class: "st-foot", "data-testid": "st-foot" },
      platforms,
      h("div", { class: "st-country" }, countryLabel, this.countrySelect, this.formatsLine, this.alsoLine),
      this.compliance,
    );

    return h(
      "section",
      { class: "st", "aria-labelledby": `${this.id}-h`, "data-testid": "studio" },
      heading,
      intro,
      top,
      this.templateSummary,
      this.picker,
      this.buildPanel.el,
      this.msg,
      h("div", { class: "st-body" }, panel, stage),
      foot,
    );
  }

  private buildFeatures(): HTMLElement {
    const list = h("ul", { class: "st-switches" });
    for (const id of MODULE_IDS) {
      const input = h("input", {
        type: "checkbox",
        role: "switch",
        id: `${this.id}-m-${id}`,
        "data-testid": `st-mod-${id}`,
      });
      input.addEventListener("change", () => {
        const on = new Set(this.state.modules);
        if (input.checked) on.add(id);
        else on.delete(id);
        this.state.modules = MODULE_IDS.filter((m) => on.has(m));
        this.changed();
      });
      const text = this.lab(h("span", {}), `mod_${id}` as Key);
      const note = this.lab(h("small", { class: "st-unsupported", hidden: true }), "modUnsupported");
      const label = h("label", { for: input.id }, icon(MODULE_ICONS[id], { size: 18 }), text, note);
      const row = h("li", { "data-module": id }, input, label);
      this.modInputs.set(id, { input, note, row });
      list.append(row);
    }
    const note = this.lab(h("p", { class: "st-hint" }), "featuresNote");
    return h(
      "div",
      { class: "st-tabpanel", role: "tabpanel", id: `${this.id}-panel-features`, "aria-labelledby": `${this.id}-tab-features`, "data-testid": "st-panel-features" },
      list,
      note,
    );
  }

  private buildStyle(): HTMLElement {
    const theme = this.radioGroup("theme", "themeLabel", THEMES, (v) => `theme_${v}` as Key, (v) => {
      this.state.theme = v;
      this.changed();
    });

    const colourRow = (input: HTMLInputElement, reset: HTMLButtonElement, label: Key, which: "brand" | "accent") => {
      const l = this.lab(h("label", { for: input.id }), label);
      this.lab(reset, "resetColour");
      input.addEventListener("input", () => {
        this.state[which] = input.value.replace("#", "").toLowerCase();
        this.changed();
      });
      reset.addEventListener("click", () => {
        this.state[which] = null;
        this.changed();
        this.syncControls();
      });
      return h("div", { class: "st-row" }, l, input, reset);
    };

    const bg = this.radioGroup("background", "backgroundLabel", BACKGROUNDS, (v) => `bg_${v}` as Key, (v) => {
      this.state.background = v;
      this.changed();
    });
    const fontLabel = this.lab(h("label", { for: this.fontSelect.id }), "fontLabel");
    for (const f of FONTS) this.fontSelect.append(this.lab(h("option", { value: f }), `font_${f}` as Key));
    this.fontSelect.addEventListener("change", () => {
      this.state.font = this.fontSelect.value as StudioState["font"];
      this.changed();
    });
    const corners = this.radioGroup("corners", "cornersLabel", CORNERS, (v) => `corners_${v}` as Key, (v) => {
      this.state.corners = v;
      this.changed();
    });

    const nameLabel = this.lab(h("label", { for: this.nameInput.id }), "nameLabel");
    this.nameInput.addEventListener("input", () => {
      this.state.name = this.nameInput.value.replace(/[\u0000-\u001f\u007f]/g, "").slice(0, NAME_MAX);
      this.changed(false);
    });
    this.nameInput.addEventListener("change", () => this.writeHash());

    const logoLabel = this.lab(h("label", { for: this.logoInput.id }), "logoLabel");
    const logoNote = this.lab(h("small", { class: "st-hint" }), "logoNote");
    this.logoInput.addEventListener("change", () => this.takeLogo());
    this.lab(this.logoRemove, "logoRemove");
    this.logoRemove.addEventListener("click", () => this.setLogo(null));

    return h(
      "div",
      { class: "st-tabpanel", role: "tabpanel", id: `${this.id}-panel-style`, "aria-labelledby": `${this.id}-tab-style`, "data-testid": "st-panel-style" },
      theme,
      colourRow(this.brandInput, this.brandReset, "brandColour", "brand"),
      colourRow(this.accentInput, this.accentReset, "accentColour", "accent"),
      bg,
      h("div", { class: "st-row" }, fontLabel, this.fontSelect),
      corners,
      h("div", { class: "st-row" }, nameLabel, this.nameInput),
      h("div", { class: "st-row st-logo-row" }, logoLabel, this.logoInput, this.logoRemove, logoNote),
    );
  }

  /** A fieldset of native radio buttons (arrow keys move between them, as everywhere). */
  private radioGroup<T extends string>(
    name: string,
    legend: Key,
    values: readonly T[],
    key: (v: T) => Key,
    onPick: (v: T) => void,
  ): HTMLElement {
    const fs = h("fieldset", { class: "st-radios", "data-testid": `st-${name}` }, this.lab(h("legend", {}), legend));
    for (const v of values) {
      const input = h("input", {
        type: "radio",
        name: `${this.id}-${name}`,
        value: v,
        id: `${this.id}-${name}-${v}`,
        "data-testid": `st-${name}-${v}`,
      });
      input.addEventListener("change", () => {
        if (input.checked) onPick(v);
      });
      this.radios.set(`${name}:${v}`, input);
      fs.append(h("label", { for: input.id }, input, this.lab(h("span", {}), key(v))));
    }
    return fs;
  }

  private fillCountries(): void {
    const names = new Intl.DisplayNames([htmlLang(this.lang)], { type: "region" });
    const options = [h("option", { value: "auto" }, this.t("countryAuto"))];
    const rest = COUNTRIES.map((c) => {
      const label = c.iso ? names.of(c.iso) ?? c.id : this.t(`country_${c.id}` as Key);
      return { id: c.id, label: label.toLocaleLowerCase(htmlLang(this.lang)) };
    }).sort((a, b) => a.label.localeCompare(b.label, htmlLang(this.lang)));
    for (const c of rest) options.push(h("option", { value: c.id }, c.label));
    this.countrySelect.replaceChildren(...options);
    this.countrySelect.value = this.state.country;
  }

  // --- interaction

  private pickTab(tab: PanelTab, focus = false): void {
    this.state.tab = tab;
    this.syncTabs();
    if (focus) this.tabBtns.get(tab)?.focus();
    this.writeHash();
  }

  private tabKey(e: KeyboardEvent): void {
    const i = PANEL_TABS.indexOf(this.state.tab);
    let next: PanelTab | null = null;
    if (e.key === "ArrowRight") next = PANEL_TABS[(i + 1) % PANEL_TABS.length] ?? null;
    else if (e.key === "ArrowLeft") next = PANEL_TABS[(i + PANEL_TABS.length - 1) % PANEL_TABS.length] ?? null;
    else if (e.key === "Home") next = PANEL_TABS[0];
    else if (e.key === "End") next = PANEL_TABS[PANEL_TABS.length - 1] ?? null;
    if (!next) return;
    e.preventDefault();
    this.pickTab(next, true);
  }

  private say(key: Key, p?: Record<string, string | number>): void {
    this.msg.textContent = this.t(key, p);
  }

  /** The device the page runs: the session's, or the one the address names while it reloads. */
  private deviceId(): string {
    if (this.session) return this.session.deviceId;
    const q = new URLSearchParams(location.search).get("device") ?? "";
    return (DEVICE_IDS as readonly string[]).includes(q) ? q : (DEVICE_IDS[0] as string);
  }

  private toggleBuild(open: boolean): void {
    this.buildPanel.el.hidden = !open;
    this.startBtn.setAttribute("aria-expanded", String(open));
    if (open) this.buildPanel.reset();
  }

  /** Take a config (a file or a saved layout) as the studio's state; the logo and the open tab stay. */
  private applyConfig(json: unknown, label: string): void {
    this.buildPanel.showSwitch(null);
    const got = fromConfig(json, DEVICE_IDS);
    if (!got.ok) {
      this.say("configInvalid", { why: got.errors.slice(0, 3).join("; ") });
      return;
    }
    this.state = { ...got.state, tab: this.state.tab };
    Object.assign(this.cardState, freshCardState());
    this.render();
    this.writeHash();
    const now = this.deviceId();
    if (got.device === now) {
      this.say("configOpened", { name: label });
    } else {
      this.buildPanel.showSwitch(got.device);
      this.say("configOtherDevice", { id: got.device, now });
    }
  }

  private countryName(id: string): string {
    const c = countryFor(id);
    const l = htmlLang(this.lang);
    const label = c?.iso ? new Intl.DisplayNames([l], { type: "region" }).of(c.iso) ?? id : this.t(`country_${id}` as Key);
    return label.toLocaleLowerCase(l);
  }

  private async copyLink(): Promise<void> {
    this.writeHash();
    try {
      await navigator.clipboard.writeText(location.href);
      this.say("copied");
    } catch {
      this.say("copyFail");
    }
  }

  private takeLogo(): void {
    const file = this.logoInput.files?.[0];
    this.logoInput.value = "";
    if (!file || file.size > LOGO_MAX_BYTES || !file.type.startsWith("image/")) {
      if (file) this.say("logoNote");
      return;
    }
    this.setLogo(URL.createObjectURL(file));
  }

  private setLogo(url: string | null): void {
    if (this.logoUrl) URL.revokeObjectURL(this.logoUrl);
    this.logoUrl = url;
    this.render();
  }

  /** A choice changed: redraw the preview at once and keep the address in step. */
  private changed(writeHash = true): void {
    this.render();
    if (writeHash) this.writeHash();
  }

  private writeHash(): void {
    if (this.el.hidden) return;
    const url = `${location.pathname}${location.search}#${formatState(this.state)}`;
    history.replaceState(null, "", url);
  }

  // --- drawing

  private syncTabs(): void {
    for (const tab of PANEL_TABS) {
      const on = tab === this.state.tab;
      const btn = this.tabBtns.get(tab);
      btn?.setAttribute("aria-selected", String(on));
      if (btn) btn.tabIndex = on ? 0 : -1;
      const panel = this.tabPanels.get(tab);
      if (panel) panel.hidden = !on;
    }
  }

  /** Put the state into every control (after a link was opened or a reset). */
  private syncControls(): void {
    const s = this.state;
    this.syncTabs();
    for (const [id, { input, note, row }] of this.modInputs) {
      const ok = this.supported.has(id);
      input.checked = ok && s.modules.includes(id);
      input.disabled = !ok;
      note.hidden = ok;
      row.toggleAttribute("data-unsupported", !ok);
    }
    const set = (name: string, value: string) => {
      const r = this.radios.get(`${name}:${value}`);
      if (r) r.checked = true;
    };
    set("theme", s.theme);
    set("background", s.background);
    set("corners", s.corners);
    set("platform", s.platform);
    this.brandInput.value = `#${s.brand ?? "2f6fed"}`;
    this.accentInput.value = `#${s.accent ?? "0f9d8a"}`;
    this.brandReset.disabled = s.brand === null;
    this.accentReset.disabled = s.accent === null;
    this.fontSelect.value = s.font;
    if (document.activeElement !== this.nameInput) this.nameInput.value = s.name;
    this.countrySelect.value = s.country;
    this.templateName.textContent = this.tplText(s.template, "title", this.lang);
    this.templateSummary.textContent = this.tplText(s.template, "summary", this.lang);
    this.playBtn.hidden = s.template === "starter";
    for (const b of this.picker.querySelectorAll<HTMLElement>("[data-template]")) {
      b.setAttribute("aria-pressed", String(b.dataset.template === s.template));
    }
    this.el.dataset.template = s.template;
  }

  /** Draw the whole preview from the state; the live values follow in tick(). */
  private render(): void {
    if (this.disposed) return;
    const s = this.state;
    this.syncControls();

    // look
    const app = this.app;
    app.dataset.theme = s.theme;
    app.dataset.bg = s.background;
    app.dataset.corners = s.corners;
    app.dataset.font = s.font;
    const css = app.style;
    if (s.brand) {
      css.setProperty("--moq-color-brand", `#${s.brand}`);
      css.setProperty("--moq-color-on-brand", textOn(s.brand));
    } else {
      css.removeProperty("--moq-color-brand");
      css.removeProperty("--moq-color-on-brand");
    }
    if (s.accent) {
      css.setProperty("--moq-color-accent", `#${s.accent}`);
      css.setProperty("--moq-color-on-accent", textOn(s.accent));
    } else {
      css.removeProperty("--moq-color-accent");
      css.removeProperty("--moq-color-on-accent");
    }
    const radii = CORNER_RADII[s.corners];
    RADIUS_TOKENS.forEach((token, i) => (radii ? css.setProperty(token, radii[i] as string) : css.removeProperty(token)));
    if (s.font === "system") css.setProperty("--moq-font-family-sans", SYSTEM_FONT);
    else if (s.font === "mono") css.setProperty("--moq-font-family-sans", "var(--moq-font-family-mono)");
    else css.removeProperty("--moq-font-family-sans");

    // frame
    this.frame.dataset.platform = s.platform;

    // header
    const appLang = this.appLang();
    app.lang = htmlLang(appLang);
    this.appName.textContent = s.name || this.tplText(s.template, "appName", appLang);
    this.appLogo.hidden = this.logoUrl === null;
    this.appMark.hidden = this.logoUrl !== null;
    if (this.logoUrl) this.appLogo.src = this.logoUrl;
    else this.appLogo.removeAttribute("src");
    this.logoRemove.hidden = this.logoUrl === null;

    // modules, in the fixed order
    const want = MODULE_IDS.filter((id) => s.modules.includes(id) && this.supported.has(id) && this.session);
    for (const [id, m] of this.mounted) {
      if (!want.includes(id)) {
        m.destroy();
        this.mounted.delete(id);
      }
    }
    const wl = htmlLang(appLang) as WidgetLang;
    for (const id of want) {
      let m = this.mounted.get(id);
      if (!m) {
        m = this.mount(id, wl);
        this.mounted.set(id, m);
      } else {
        m.setLang(wl);
      }
    }
    this.appBody.replaceChildren(...want.map((id) => (this.mounted.get(id) as Mounted).el));
    // between two devices (no session for a moment) the preview is blank, not "no features on"
    const none = want.length === 0 && this.session !== null;
    this.appEmpty.textContent = none ? this.at("emptyPreview") : "";
    this.appEmpty.hidden = !none;

    this.renderFooter();
    if (!this.buildPanel.el.hidden) this.buildPanel.refresh();
    this.tick(true);
  }

  private renderFooter(): void {
    const c = countryFor(this.state.country);
    const locale = this.locale();
    const now = new Date();
    const num = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(12345.6);
    const date = new Intl.DateTimeFormat(locale, { dateStyle: "short" }).format(now);
    const units = c?.units ?? "metric";
    this.formatsLine.textContent = this.t("formatsLine", {
      lang: this.t(`langName_${this.appLang()}` as Key),
      num,
      date,
      unit: this.t(units === "imperial" ? "unit_imperial" : "unit_metric"),
    });

    // every chosen country says which notes apply; the first one's region names the footer
    const extra = this.state.country === "auto" ? [] : this.state.more;
    this.alsoLine.hidden = extra.length === 0;
    this.alsoLine.textContent = extra.length ? this.t("alsoCountries", { list: extra.map((id) => this.countryName(id)).join(", ") }) : "";
    const regions = countryList(this.state).map((id) => regionFor(countryFor(id)?.region ?? "unknown"));
    if (regions.length === 0) regions.push(regionFor("unknown"));
    const region = regions[0] as (typeof regions)[number];
    const regimes = new Map(regions.flatMap((r) => r.regimes).map((r) => [r.id, r]));
    const ages = regions.map((r) => r.defaults.min_age).filter((n): n is number => n !== null);
    const days = regions.map((r) => r.defaults.rights_response_days).filter((n): n is number => n !== null);
    const d = {
      min_age: ages.length ? Math.max(...ages) : null,
      rights_response_days: days.length ? Math.min(...days) : null,
      notice_languages: [...new Set(regions.flatMap((r) => r.defaults.notice_languages))],
    };
    const items: HTMLElement[] = [];
    if (regimes.size === 0) items.push(h("li", {}, this.t("complianceStrictest")));
    for (const r of regimes.values()) {
      items.push(
        h(
          "li",
          { "data-regime": r.id },
          h("a", { href: COMPLIANCE_BASE + r.page, target: "_blank", rel: "noopener noreferrer" }, r.name),
        ),
      );
    }
    const facts = [this.t("complianceDefaults")];
    if (d.min_age !== null) facts.push(this.t("complianceMinAge", { n: d.min_age }));
    if (d.rights_response_days !== null) facts.push(this.t("complianceDays", { n: d.rights_response_days }));
    if (d.notice_languages.length) facts.push(this.t("complianceNoticeLangs", { langs: d.notice_languages.join(", ") }));
    this.compliance.dataset.region = region.id;
    const minors = templateDef(this.state.template)?.minors === true;
    this.compliance.toggleAttribute("data-minors", minors);
    const head: HTMLElement[] = [h("h3", {}, this.t("complianceHeading"))];
    if (minors) head.push(h("p", { class: "st-minors", "data-testid": "st-minors" }, this.t("complianceMinors")));
    this.compliance.replaceChildren(
      ...head,
      h("ul", { "data-testid": "st-regimes" }, ...items),
      h("p", { "data-testid": "st-defaults" }, facts.join(" ")),
      h("p", { class: "st-hint" }, this.t("complianceDisclaimer", { date: "2026-12-09" })),
    );
  }

  // --- the modules

  private mount(id: ModuleId, lang: WidgetLang): Mounted {
    const wrap = <P>(w: WidgetHandle<P>): Mounted => ({
      el: w.el,
      key: "",
      update: (p) => w.update(p as Partial<P>),
      setLang: (l) => w.setLang(l),
      destroy: () => w.destroy(),
    });
    let m: Mounted;
    switch (id) {
      case "hr":
        m = wrap(createHeartRate({ bpm: null }, { lang }));
        break;
      case "steps":
        m = wrap(createStepsRing({ steps: null, goal: STEP_GOAL }, { lang }));
        break;
      case "sleep":
        m = wrap(createSleepChart({ stages: null }, { lang }));
        break;
      case "workouts":
        m = wrap(createWorkoutCard(this.workoutProps(), { lang }));
        break;
      case "history":
        m = wrap(createHistoryList({ items: [] }, { lang }));
        break;
      case "goals":
        m = wrap(createGoalProgress({ label: this.at("goalSteps"), value: 0, goal: STEP_GOAL }, { lang }));
        break;
      case "alerts":
        m = wrap(createAlerts({ items: [] }, { lang }));
        break;
      case "integrations":
        m = this.integrationsCard();
        break;
      default:
        m = mountCard(id, this.ctx, lang) as Mounted; // every other id is a template card
    }
    m.el.dataset.module = id;
    return m;
  }

  /** Not a shared widget yet: a small card in the widgets' own classes, so it follows the theme. */
  private integrationsCard(): Mounted {
    const el = h("article", { class: "moq-w st-integrations", "data-testid": "st-integrations" });
    const draw = () => {
      const head = h("div", { class: "moq-w-head" }, icon("globe", { size: 20 }));
      head.append(h("h3", { class: "moq-w-title" }, this.at("mod_integrations" as Key)));
      el.replaceChildren(head, h("p", { class: "moq-w-body" }, this.at("integrationsBody")));
    };
    draw();
    return { el, key: "", update: () => undefined, setLang: () => draw(), destroy: () => el.remove() };
  }

  private workoutProps(): WorkoutCardProps {
    const w = this.workout;
    return {
      state: w.state,
      elapsedS: Math.floor(w.elapsedS),
      avgBpm: w.count ? Math.round(w.sum / w.count) : null,
      maxBpm: w.max,
      onStart: () => {
        const now = this.session?.host.now() ?? 0;
        this.workout = { state: "running", startedAt: now, elapsedS: 0, sum: 0, count: 0, max: null };
        this.tick(true);
      },
      onStop: () => {
        this.workout.state = "finished";
        this.tick(true);
      },
    };
  }

  private schedule(): void {
    if (this.raf || this.disposed || this.el.hidden) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.tick(false);
    });
  }

  /** Push the twin's values into the mounted widgets; each one redraws only when its props change. */
  private tick(force: boolean): void {
    if (this.disposed || !this.session) return;
    const s = this.view() ?? this.session.host.snapshot();
    const host = this.session.host;
    this.liveNote.hidden = !this.live;
    const locale = this.locale();
    const c = countryFor(this.state.country);

    // the "today" line shows the country's formats on live numbers
    const km = s.distance / 1000;
    const dist = c?.units === "imperial" ? km / 1.609344 : km;
    const distText = `${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(dist)} ${this.at(
      c?.units === "imperial" ? "unit_imperial" : "unit_metric",
    )}`;
    const day = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(new Date());
    this.appToday.textContent = `${day.toLocaleLowerCase(locale)} · ${distText}`;
    this.frameTime.textContent = new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(new Date());

    const w = this.workout;
    if (w.state === "running") {
      w.elapsedS = host.now() - w.startedAt;
      // sample only on the twin's own state events: a forced redraw (a click) is not a reading
      if (!force && s.link_up && s.worn) {
        w.sum += s.heart_rate;
        w.count += 1;
        w.max = Math.max(w.max ?? 0, s.heart_rate);
      }
    }

    const props: Partial<Record<ModuleId, unknown>> = {
      hr: { bpm: s.link_up ? s.heart_rate : null, state: s.link_up ? "measuring" : "stale" },
      steps: { steps: s.steps, goal: STEP_GOAL },
      goals: { label: this.at("goalSteps"), value: s.steps, goal: STEP_GOAL },
      alerts: { items: this.alerts(s) },
      workouts: this.workoutProps(),
    };
    if (this.mounted.has("sleep") || this.mounted.has("history")) {
      props.sleep = this.lastNight();
      props.history = { items: this.historyItems(locale) };
    }
    for (const id of this.mounted.keys()) {
      if (!(id in props)) props[id] = cardProps(id, this.ctx);
    }
    for (const [id, m] of this.mounted) {
      const p = props[id];
      if (p === undefined) continue;
      const key = JSON.stringify(p);
      if (!force && key === m.key) continue;
      m.key = key;
      m.update(p);
    }
  }

  private alerts(s: Snapshot): AlertItem[] {
    const items: AlertItem[] = [];
    if (!s.link_up) items.push({ level: "danger", text: this.at("alertLinkDown") });
    if (!s.worn) items.push({ level: "info", text: this.at("alertNotWorn") });
    if (s.battery <= 20 && !s.charging) items.push({ level: "warning", text: this.at("alertLowBattery", { n: s.battery }) });
    return items;
  }

  private lastNight(): { stages: { deep: number; light: number; rem: number; awake: number; other: number } | null; date?: string } {
    const night = this.session?.host.twin.state.sleep_log[0];
    if (!night) return { stages: null };
    const stages = { deep: 0, light: 0, rem: 0, awake: 0, other: 0 };
    for (const [name, mins] of night.stages) {
      if (name === "deep" || name === "light" || name === "rem" || name === "awake") stages[name] += mins;
      else stages.other += mins;
    }
    return { stages, date: dayIso(night.day) };
  }

  private historyItems(locale: string): HistoryItem[] {
    const state = this.session?.host.twin.state;
    if (!state) return [];
    const items: HistoryItem[] = [];
    const nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
    for (const night of state.sleep_log.slice(0, 3)) {
      const total = night.stages.reduce((n, [name, m]) => (name === "awake" ? n : n + m), 0);
      items.push({
        id: `sleep-${night.day}`,
        kind: "sleep",
        at: localTime(night.day, night.end), // the wake-up time
        title: this.at("historySleep"),
        detail: this.at("historyMinutes", { h: Math.floor(total / 60), m: total % 60 }),
      });
    }
    const days = [...state.step_days.keys()].sort((a, b) => b - a).slice(1, 4); // past days, newest first
    for (const day of days) {
      const steps = (state.step_days.get(day) ?? []).reduce((n, slot) => n + slot.steps, 0);
      // the day's total, as of the end of that day
      items.push({ id: `steps-${day}`, kind: "steps", at: localTime(day, 23 * 60 + 59), title: this.at("historySteps"), detail: nf.format(steps) });
    }
    return items.sort((a, b) => b.at.localeCompare(a.at));
  }
}

/** A twin day number (days since 1970-01-01) as an ISO day, which the widgets show as a day. */
function dayIso(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

/** A twin day and a minute of that day as a local date-time (no zone: the twin's clock is local). */
function localTime(day: number, minute: number): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dayIso(day)}T${pad(Math.floor(minute / 60) % 24)}:${pad(minute % 60)}:00`;
}
