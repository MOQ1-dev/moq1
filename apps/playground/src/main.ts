// The Playground page: one shared twin, the device on the left, the app config on the right. The app
// config's preview is the one app on the page: it talks to the twin over the spec's bytes (applink.ts,
// started with the session) and reacts to everything done on the device side. The page shell is small;
// the twin, the SDK and the recordings load on demand (session.ts).
//
// window.moq1Playground = { host, deviceId } holds the shared twin (the e2e tests read it, and a
// white-label app opened with ?twin=parent in a frame of this page would find it there); a device switch
// stops the old host and its preview link, creates the new ones and updates it.

import type { Lang as WidgetLang } from "@moq1/widgets";
import "./page.css";
// Only the device list is needed up front: import the small generated file, not the whole SDK.
import { DEVICE_IDS, DEVICES } from "../../../sdk/ts/src/generated/devices.ts";
import { h } from "./dom.ts";
import { tr, type Key } from "./i18n.ts";
import { detectLang, htmlLang, nextLang, type Lang } from "./lang.ts";
import { DevicePanel } from "./panel.ts";
import type { MeasuresHandle } from "./measures.ts";
import type { MeasureAccess } from "./measures/types.ts";
import type { GameHandle, PanelContext, PanelHandle, PressSource } from "./panels.ts";
import type { Decoded } from "@moq1/sdk";
import type { RealBandHandle } from "./realband.ts";
import type { PlaygroundHandle, Session } from "./session.ts";
import type { StudioHandle } from "./studio.ts";
import type { ViewMode } from "./views/index.ts";

declare global {
  interface Window {
    moq1Playground?: PlaygroundHandle;
  }
}

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// [B] goes home: the github org page is MOQ1.dev's home, where all the information is. The front door at
// moq1.dev stays reachable by typing it; no page on the site links "/" as home.
const HOME = "https://github.com/MOQ1-dev";

const params = new URLSearchParams(location.search);
let lang: Lang = detectLang(location.search, navigator.languages ?? [navigator.language ?? "en"]);
const forced = params.get("view");
const forcedMode: ViewMode | "auto" = forced === "3d" || forced === "2d" ? forced : "auto";

const requested = params.get("device");
let deviceId: string = (DEVICE_IDS as readonly string[]).includes(requested ?? "") ? (requested as string) : (DEVICE_IDS[0] as string);

let session: Session | null = null;
let panel: DevicePanel | null = null;
let generation = 0;
let wantedMode: ViewMode | "auto" = forcedMode;

// The app side is one view, "app config": the studio and its preview. The studio is its own chunk,
// loaded at page start right after the twin; its state lives in the URL fragment (#studio&...), written
// once the builder changes something. If the chunk never loads, the device side still works.
// (the same test as wantsStudio in studio/state.ts, repeated here so the shell does not import it)
const wantsStudio = () => new URLSearchParams(location.hash.slice(1)).has("studio");
let studio: StudioHandle | null = null;
let studioLoad: Promise<StudioHandle | null> | null = null;

// The real-band mode (Web Bluetooth): a toggle shown only where the browser has the API on a secure
// page. Its panel is its own chunk; while it follows a band, the studio preview gets the band's values.
// (the same test as webBluetooth() in realband/link.ts, repeated so the shell does not import it)
const hasWebBluetooth = (): boolean => {
  const bt = (navigator as { bluetooth?: { requestDevice?: unknown } }).bluetooth;
  return window.isSecureContext && typeof bt?.requestDevice === "function";
};
let realOn = false;
let real: RealBandHandle | null = null;
let realLive: Parameters<StudioHandle["setLive"]>[0] = null;

// The measurements panel: opened by [M] or its button, never on load. Its own chunk, loaded the first time.
let measuresOn = false;
let measures: MeasuresHandle | null = null;

// The side panels: device controls ([C]), the tap game ([G]) and the capability list ("what this device
// can do", a button under the device view). Each is its own chunk, loaded the first time it opens;
// all are closed on load, so the demo path never sees them.
type SideName = "controls" | "game" | "matrix";
const SIDE_NAMES: readonly SideName[] = ["controls", "game", "matrix"];
const SIDE_LOADERS: Record<SideName, () => Promise<(root: HTMLElement, ctx: PanelContext) => PanelHandle>> = {
  controls: () => import("./controls.ts").then((m) => m.createControls),
  game: () => import("./game.ts").then((m) => m.createGame),
  matrix: () => import("./matrix.ts").then((m) => m.createMatrix),
};
const SIDE_FAIL: Record<SideName, Key> = { controls: "controlsLoadFail", game: "gameLoadFail", matrix: "matrixLoadFail" };
const side: Record<SideName, { on: boolean; handle: PanelHandle | null }> = {
  controls: { on: false, handle: null },
  game: { on: false, handle: null },
  matrix: { on: false, handle: null },
};

const t = (key: Key, p?: Record<string, string | number>) => tr(lang, key, p);

// --- address

function writeAddress(): void {
  const url = new URL(location.href);
  url.searchParams.set("lang", lang);
  url.searchParams.set("device", deviceId);
  if (forcedMode !== "auto") url.searchParams.set("view", forcedMode);
  history.replaceState(null, "", url.pathname + url.search + url.hash);
}

// --- language

function applyLang(): void {
  document.documentElement.lang = htmlLang(lang);
  document.title = t("pageTitle");
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n]")) {
    el.textContent = t(el.dataset.i18n as Key);
  }
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n-aria]")) {
    el.setAttribute("aria-label", t(el.dataset.i18nAria as Key));
  }
  for (const el of document.querySelectorAll<HTMLElement>("[data-i18n-title]")) {
    el.setAttribute("title", t(el.dataset.i18nTitle as Key));
  }
  $("lang-now").textContent = lang.toUpperCase();
  const note = $("translation-note");
  note.hidden = lang === "en";
  note.textContent = lang === "en" ? "" : t("translationNote");
  document.querySelector("[data-testid='legal-link']")?.setAttribute("href", `/legal/?lang=${lang}`);
  panel?.setT(t, htmlLang(lang) as WidgetLang);
  studio?.setLang(lang);
  real?.setLang(lang);
  measures?.setLang(lang);
  for (const name of SIDE_NAMES) side[name].handle?.setLang(lang);
  if (!session) $("status").textContent = t("loading");
  writeAddress();
}

function setLang(next: Lang): void {
  lang = next;
  applyLang();
}

// --- device picker and view toggles

function buildPicker(): void {
  const select = $<HTMLSelectElement>("device");
  for (const id of DEVICE_IDS) {
    const info = DEVICES[id];
    select.append(h("option", { value: id, "data-category": info.category }, id));
  }
  select.value = deviceId;
  select.addEventListener("change", () => void switchDevice(select.value));
}

function showMode(mode: ViewMode): void {
  $("mode-3d").setAttribute("aria-pressed", String(mode === "3d"));
  $("mode-2d").setAttribute("aria-pressed", String(mode === "2d"));
}

async function pickMode(mode: ViewMode): Promise<void> {
  wantedMode = mode;
  await panel?.setMode(mode);
}

// --- the shared twin and the preview's link to it

let unlink: (() => void) | null = null;

/** The preview follows what the bytes say (heart rate, steps, battery, link...), and a button report the
 *  app's client decoded goes to the preview and the tap game. */
function followLink(next: Session): void {
  unlink?.();
  studio?.setLink(next.appLink.current());
  const offValues = next.appLink.on((overlay) => studio?.setLink(overlay));
  const offPackets = next.appLink.onPacket((d) => onPacket(d, "twin"));
  unlink = () => {
    offValues();
    offPackets();
  };
}

/** A `device_report` `button_event` (a touch on the device), from the twin or from a real unit. */
function onPacket(d: Decoded, source: PressSource): void {
  if (d.command !== "device_report" || d.kind !== "button_event") return;
  const event = String(d.fields.event);
  (side.game.handle as GameHandle | null)?.press(event, source);
  studio?.showTouch(event);
}

async function start(): Promise<void> {
  const mine = ++generation;
  const status = $("status");
  status.textContent = t("loading");
  try {
    const { createSession } = await import("./session.ts");
    const next = await createSession(deviceId);
    if (mine !== generation) {
      next.dispose();
      return;
    }
    session = next;
    window.moq1Playground = { host: next.host, deviceId };
    status.textContent = "";
    panel = new DevicePanel($("device-root"), {
      session: next,
      category: DEVICES[deviceId as keyof typeof DEVICES].category,
      mode: wantedMode,
      t,
      widgetLang: htmlLang(lang) as WidgetLang,
      onMode: showMode,
      onMatrix: () => void setSide("matrix", !side.matrix.on),
    });
    studio?.setSession({ host: next.host, deviceId });
    followLink(next);
    measures?.refresh();
  } catch (err) {
    if (mine !== generation) return;
    console.error("Playground: the twin did not start", err);
    status.textContent = t("loadFail");
  }
}

async function switchDevice(id: string): Promise<void> {
  if (id === deviceId && session) return;
  deviceId = id;
  $<HTMLSelectElement>("device").value = id; // also when the real device panel asked for it
  real?.setDevice(id); // a band read with the old spec is let go
  generation += 1; // a start that is still loading gives up
  unlink?.();
  unlink = null;
  panel?.dispose();
  panel = null;
  studio?.setSession(null);
  session?.dispose();
  session = null;
  window.moq1Playground = undefined;
  measures?.setDevice(id); // the list follows the device; it reads the new twin once that is up (start)
  writeAddress();
  await start();
  if (deviceId !== id) return; // another switch came while this one started
  for (const name of SIDE_NAMES) side[name].handle?.setDevice(id);
}

// --- tabs (narrow screens): both halves stay in the page, one is hidden by CSS

function selectTab(which: "device" | "app", focus = false): void {
  $("split").dataset.tab = which;
  for (const name of ["device", "app"] as const) {
    const tab = $(`tab-${name}`);
    const on = name === which;
    tab.setAttribute("aria-selected", String(on));
    tab.tabIndex = on ? 0 : -1;
    if (on && focus) tab.focus();
  }
}

function bindTabs(): void {
  $("tab-device").addEventListener("click", () => selectTab("device"));
  $("tab-app").addEventListener("click", () => selectTab("app"));
  for (const name of ["device", "app"] as const) {
    $(`tab-${name}`).addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowLeft" || e.key === "Home" || e.key === "End") {
        e.preventDefault();
        selectTab(e.key === "ArrowLeft" || e.key === "Home" ? "device" : "app", true);
      }
    });
  }
}

// --- the app side: the studio

function loadStudio(): Promise<StudioHandle | null> {
  studioLoad ??= (async () => {
    const root = $("studio-root");
    const wait = document.createElement("p");
    wait.className = "studio-loading";
    wait.setAttribute("role", "status");
    wait.dataset.i18n = "studioLoading";
    wait.textContent = t("studioLoading");
    root.replaceChildren(wait);
    try {
      const { createStudio } = await import("./studio.ts");
      wait.remove();
      studio = createStudio(root, { lang, session: session ? { host: session.host, deviceId } : null });
      if (session) followLink(session);
      if (realLive) studio.setLive(realLive);
      return studio;
    } catch (err) {
      console.error("Playground: the studio did not load", err);
      wait.dataset.i18n = "studioLoadFail";
      wait.textContent = t("studioLoadFail");
      studioLoad = null; // try again on the next open
      return null;
    }
  })();
  return studioLoad;
}

/** [S]: open or close the "start building" panel (on a narrow screen, the app tab comes first). */
async function toggleBuild(): Promise<void> {
  selectTab("app");
  const s = await loadStudio();
  s?.toggleBuild();
}

function bindHash(): void {
  // a pasted or followed link with #studio: the studio itself applies it; on a narrow screen show its tab
  window.addEventListener("hashchange", () => {
    if (wantsStudio()) selectTab("app");
  });
}

// --- the real band (Web Bluetooth), next to the twin

function followReal(live: Parameters<StudioHandle["setLive"]>[0]): void {
  realLive = live;
  studio?.setLive(live);
  measures?.refresh(); // a unit that connected or left changes where the settings are read from
}

async function setReal(on: boolean): Promise<void> {
  if (on === realOn) return;
  realOn = on;
  const root = $("real-root");
  $("real-toggle").setAttribute("aria-pressed", String(on));
  $("pane-device").dataset.real = on ? "on" : "off";
  root.hidden = !on;
  if (!on) {
    real?.dispose(); // disconnects the band; nothing was stored
    real = null;
    followReal(null);
    return;
  }
  selectTab("device");
  try {
    const { createRealBand } = await import("./realband.ts");
    if (!realOn || real) return; // switched off (or opened) while the chunk loaded
    real = createRealBand(root, {
      lang,
      deviceId,
      onFollow: followReal,
      // the unit that was connected is a ring (or a band): the device menu follows it
      onDevice: (id) => void switchDevice(id),
      onClose: () => {
        void setReal(false);
        $("real-toggle").focus();
      },
      onPacket: (d) => onPacket(d, "real"),
    });
  } catch (err) {
    console.error("Playground: the real band panel did not load", err);
    root.textContent = t("realLoadFail");
  }
}

function bindReal(): void {
  if (!hasWebBluetooth()) return; // the mode stays hidden where the browser cannot reach a band
  const toggle = $("real-toggle");
  toggle.hidden = false;
  toggle.addEventListener("click", () => void setReal(!realOn));
}

// --- the measurements panel (the twin's settings, or a connected unit's, read only)

/** How the panel reaches the device now: a connected real unit first, else the twin, else not yet. */
function measureAccess(): MeasureAccess | null {
  return real?.access() ?? session?.appLink.access ?? null;
}

async function setMeasures(on: boolean): Promise<void> {
  if (on === measuresOn) return;
  measuresOn = on;
  const root = $("measures-root");
  $("measures-toggle").setAttribute("aria-pressed", String(on));
  root.hidden = !on;
  if (!on) {
    measures?.dispose();
    measures = null;
    return;
  }
  selectTab("device");
  try {
    const { createMeasures } = await import("./measures.ts");
    if (!measuresOn || measures) return; // switched off (or opened) while the chunk loaded
    measures = createMeasures(root, {
      lang,
      deviceId,
      access: measureAccess,
      onClose: () => {
        void setMeasures(false);
        $("measures-toggle").focus();
      },
    });
  } catch (err) {
    console.error("Playground: the measurements panel did not load", err);
    root.textContent = t("measuresLoadFail");
  }
}

// --- the side panels (device controls, tap game, capability list)

/** The button that opens a side panel (the matrix's is under the device view, made again per device). */
function sideToggle(name: SideName): HTMLElement | null {
  return name === "matrix" ? document.querySelector<HTMLElement>("[data-testid='matrix-open']") : $(`${name}-toggle`);
}

async function setSide(name: SideName, on: boolean): Promise<void> {
  const s = side[name];
  if (on === s.on) return;
  s.on = on;
  const root = $(`${name}-root`);
  sideToggle(name)?.setAttribute("aria-pressed", String(on));
  root.hidden = !on;
  if (!on) {
    s.handle?.dispose();
    s.handle = null;
    return;
  }
  selectTab("device");
  try {
    const create = await SIDE_LOADERS[name]();
    if (!s.on || s.handle) return; // switched off (or opened) while the chunk loaded
    s.handle = create(root, {
      lang,
      deviceId,
      session: () => session,
      realConnected: () => real?.access() != null,
      onClose: () => {
        void setSide(name, false);
        sideToggle(name)?.focus();
      },
    });
    root.scrollIntoView?.({ block: "nearest" });
  } catch (err) {
    console.error(`Playground: the ${name} panel did not load`, err);
    root.textContent = t(SIDE_FAIL[name]);
  }
}

// --- keys

function bindKeys(): void {
  document.addEventListener("keydown", (e) => {
    if (!e.key || e.repeat || e.isComposing) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
    const k = e.key.toLowerCase();
    if (k === "l") setLang(nextLang(lang));
    else if (k === "d") $("device").focus();
    else if (k === "b") location.href = HOME;
    else if (k === "r" && hasWebBluetooth()) void setReal(!realOn);
    else if (k === "s") void toggleBuild();
    else if (k === "m") void setMeasures(!measuresOn);
    else if (k === "c") void setSide("controls", !side.controls.on);
    else if (k === "g") void setSide("game", !side.game.on);
  });
}

// --- start

buildPicker();
bindTabs();
bindHash();
bindReal();
bindKeys();
$("lang").addEventListener("click", () => setLang(nextLang(lang)));
$("measures-toggle").addEventListener("click", () => void setMeasures(!measuresOn));
$("controls-toggle").addEventListener("click", () => void setSide("controls", !side.controls.on));
$("game-toggle").addEventListener("click", () => void setSide("game", !side.game.on));
$("mode-3d").addEventListener("click", () => void pickMode("3d"));
$("mode-2d").addEventListener("click", () => void pickMode("2d"));
applyLang();
void start();
void loadStudio(); // right after the twin starts: the studio is the app side, not a click away
if (wantsStudio()) selectTab("app");
