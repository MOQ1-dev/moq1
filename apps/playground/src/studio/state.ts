// The studio's state and its place in the address: everything the builder picks (template, modules,
// style, platform, country) lives in the URL fragment, so a link reopens the same layout. Nothing is
// stored anywhere else and nothing is sent to a server. The uploaded logo is the one exception: it
// stays in the page's memory only (a fragment is no place for an image, and it is the builder's file).
//
// The fragment looks like `#studio&m=hr.steps.sleep&th=night&brand=2f6fed&pf=ios&cc=br`. Every key is
// optional; a value this page does not know is dropped and the default is used instead, so an old or
// hand-edited link never breaks the page. The order of `m` is the order of the features on the screen.

import type { CapabilityId } from "../../../../sdk/ts/src/generated/capabilities.ts";
import { TEMPLATE_ORDER, hex6, templateDef } from "./templates.ts";

/** The eight first modules are the starter's; the rest arrived with the templates. */
export const MODULE_IDS = [
  "hr",
  "steps",
  "sleep",
  "workouts",
  "history",
  "goals",
  "alerts",
  "integrations",
  "streak",
  "team",
  "checkin",
  "device",
  "zones",
  "clients",
  "minutes",
  "class",
  "routine",
  "weekly",
  "breathing",
  "consent",
  "sessions",
  "export",
] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

/** What a module needs from the device (the same capability ids as the widgets' `needs`). */
export const MODULE_NEEDS: Record<ModuleId, readonly CapabilityId[]> = {
  hr: ["live_heart_rate"],
  steps: ["live_activity"],
  sleep: ["sleep_history"],
  workouts: ["live_heart_rate"],
  history: ["steps_history"],
  goals: ["live_activity"],
  alerts: ["battery"],
  integrations: [],
  streak: ["steps_history"],
  team: ["live_activity"],
  checkin: [],
  device: ["battery"],
  zones: ["live_heart_rate"],
  clients: ["live_heart_rate"],
  minutes: ["live_activity"],
  class: ["live_activity"],
  routine: ["sleep_history"],
  weekly: ["sleep_history", "steps_history"],
  breathing: ["live_heart_rate"],
  consent: [],
  sessions: [],
  export: [],
};

export const THEMES = ["clear", "night", "friendly"] as const;
export type Theme = (typeof THEMES)[number];
export const BACKGROUNDS = ["plain", "tinted", "gradient"] as const;
export type Background = (typeof BACKGROUNDS)[number];
export const FONTS = ["inter", "system", "mono"] as const;
export type Font = (typeof FONTS)[number];
export const CORNERS = ["sharp", "rounded", "round"] as const;
export type Corners = (typeof CORNERS)[number];
export const PLATFORMS = ["web", "android", "ios"] as const;
export type Platform = (typeof PLATFORMS)[number];
/** The starter (the studio's blank layout) and the eight templates of apps/templates/. */
export const TEMPLATES = ["starter", ...TEMPLATE_ORDER] as const;
export type Template = (typeof TEMPLATES)[number];

export const PANEL_TABS = ["features", "style"] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

export interface StudioState {
  template: Template;
  modules: ModuleId[];
  theme: Theme;
  /** six lower-case hex digits without "#", or null for the theme's own colour */
  brand: string | null;
  accent: string | null;
  background: Background;
  font: Font;
  corners: Corners;
  /** the app's name in the preview; empty for the default name */
  name: string;
  platform: Platform;
  /** a country id from countries.ts, or "auto" (the strictest defaults, the page's language) */
  country: string;
  /** the further countries after the first, in order (always empty when country is "auto") */
  more: string[];
  tab: PanelTab;
}

/** Every country of the state, the preview's first; empty for "auto". */
export function countryList(s: Pick<StudioState, "country" | "more">): string[] {
  return s.country === "auto" ? [] : [s.country, ...s.more];
}

/** A list of country ids (already known, any order of duplicates) as the state's two fields. */
export function countryFields(list: readonly string[]): Pick<StudioState, "country" | "more"> {
  const ids = [...new Set(list)];
  return ids.length ? { country: ids[0] as string, more: ids.slice(1) } : { country: "auto", more: [] };
}

/** The footer picker's choice: it becomes the first and the others stay; "auto" clears the list. */
export function pickCountry(s: StudioState, id: string): Pick<StudioState, "country" | "more"> {
  if (id === "auto") return { country: "auto", more: [] };
  return countryFields([id, ...countryList(s).filter((c) => c !== id)]);
}

export const NAME_MAX = 32;

export function defaultState(): StudioState {
  return {
    template: "starter",
    modules: ["hr", "steps", "sleep", "goals", "alerts"],
    theme: "clear",
    brand: null,
    accent: null,
    background: "plain",
    font: "inter",
    corners: "rounded",
    name: "",
    platform: "web",
    country: "auto",
    more: [],
    tab: "features",
  };
}

const pick = <T extends string>(list: readonly T[], value: string | null, fallback: T): T =>
  value !== null && (list as readonly string[]).includes(value) ? (value as T) : fallback;

/**
 * The layout a template starts from: its modules and its look (from its brand.json). The starter is
 * the defaults. Platform, country, tab and the app name are the builder's, not the template's.
 */
export function templateState(t: Template): StudioState {
  const d = defaultState();
  const def = t === "starter" ? undefined : templateDef(t);
  if (!def) return d;
  const b = def.brand;
  return {
    ...d,
    template: t,
    modules: MODULE_IDS.filter((id) => def.modules.includes(id)),
    theme: pick(THEMES, b.theme ?? null, d.theme),
    brand: hex6(b.colors?.primary),
    accent: hex6(b.colors?.accent),
    background: pick(BACKGROUNDS, def.background, d.background),
    font: pick(FONTS, b.font ?? null, d.font),
    corners: pick(CORNERS, b.corners ?? null, d.corners),
  };
}

const HEX = /^[0-9a-f]{6}$/;

function colour(value: string | null): string | null {
  if (value === null) return null;
  const v = value.replace(/^#/, "").toLowerCase();
  return HEX.test(v) ? v : null;
}

/** Does this fragment ask for the studio? (`#studio` alone is enough.) */
export function wantsStudio(hash: string): boolean {
  return new URLSearchParams(hash.replace(/^#/, "")).has("studio");
}

/**
 * The state a fragment describes. `countries` is the list of country ids the page knows (passed in
 * so this file stays free of the country table). Unknown values fall back to the defaults.
 */
export function parseState(hash: string, countries: readonly string[]): StudioState {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  // the template sets the starting layout; every other key in the link overrides one part of it
  const d = templateState(pick(TEMPLATES, q.get("t"), "starter"));
  const m = q.get("m");
  // the order of `m` is the screen order: known ids only, the first occurrence of each
  const modules =
    m === null
      ? d.modules
      : [...new Set(m.split("."))].filter((id): id is ModuleId => (MODULE_IDS as readonly string[]).includes(id));
  const name = (q.get("name") ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, NAME_MAX);
  // `cc` is a dot list (`br.pt`; the first is the preview's); an old single value is a list of one
  const cc = (q.get("cc") ?? "").split(".").filter((id) => id !== "auto" && countries.includes(id));
  const where = cc.length ? countryFields(cc) : { country: d.country, more: d.more };
  // a colour key: absent = the template's colour, "-" = the theme's own, a bad value = the template's
  const col = (key: string, fallback: string | null) => {
    const v = q.get(key);
    if (v === null) return fallback;
    if (v === "-") return null;
    return colour(v) ?? fallback;
  };
  return {
    template: d.template,
    modules,
    theme: pick(THEMES, q.get("th"), d.theme),
    brand: col("brand", d.brand),
    accent: col("accent", d.accent),
    background: pick(BACKGROUNDS, q.get("bg"), d.background),
    font: pick(FONTS, q.get("font"), d.font),
    corners: pick(CORNERS, q.get("corners"), d.corners),
    name,
    platform: pick(PLATFORMS, q.get("pf"), d.platform),
    ...where,
    tab: pick(PANEL_TABS, q.get("tab"), d.tab),
  };
}

/** The fragment for a state, without the "#". Defaults are left out, so a plain link stays short. */
export function formatState(s: StudioState): string {
  const d = templateState(s.template);
  const q = new URLSearchParams();
  q.set("studio", "");
  if (s.template !== "starter") q.set("t", s.template);
  // `m` is written when the set or the order differs from the template's (the order is the screen order)
  const mods = [...new Set(s.modules)].filter((id) => (MODULE_IDS as readonly string[]).includes(id));
  if (mods.join(".") !== d.modules.join(".")) q.set("m", mods.join("."));
  if (s.theme !== d.theme) q.set("th", s.theme);
  if (s.brand !== d.brand) q.set("brand", s.brand ?? "-");
  if (s.accent !== d.accent) q.set("accent", s.accent ?? "-");
  if (s.background !== d.background) q.set("bg", s.background);
  if (s.font !== d.font) q.set("font", s.font);
  if (s.corners !== d.corners) q.set("corners", s.corners);
  if (s.name) q.set("name", s.name);
  if (s.platform !== d.platform) q.set("pf", s.platform);
  if (s.country !== "auto") q.set("cc", countryList(s).join("."));
  if (s.tab !== d.tab) q.set("tab", s.tab);
  // "studio=" reads better as "studio"; an empty module list must stay "m=" (it means "none").
  return q.toString().replace(/^studio=(&|$)/, "studio$1");
}

/** The modules a device can feed, from its capability map. */
export function supportedModules(caps: Partial<Record<CapabilityId, { available: boolean }>>): Set<ModuleId> {
  return new Set(MODULE_IDS.filter((id) => MODULE_NEEDS[id].every((need) => caps[need]?.available === true)));
}

/** Black or white text on a background colour, whichever reads better (WCAG relative luminance). */
export function textOn(hex: string): "#000000" | "#ffffff" {
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * lin(0) + 0.7152 * lin(2) + 0.0722 * lin(4);
  // contrast with white is 1.05 / (l + 0.05); with black (l + 0.05) / 0.05
  return 1.05 / (l + 0.05) >= (l + 0.05) / 0.05 ? "#ffffff" : "#000000";
}
