// The studio's state and its place in the address: everything the builder picks (template, modules,
// style, platform, country) lives in the URL fragment, so a link reopens the same layout. Nothing is
// stored anywhere else and nothing is sent to a server. The uploaded logo is the one exception: it
// stays in the page's memory only (a fragment is no place for an image, and it is the builder's file).
//
// The fragment looks like `#studio&m=hr.steps.sleep&th=night&brand=2f6fed&pf=ios&cc=br`. Every key is
// optional; a value this page does not know is dropped and the default is used instead, so an old or
// hand-edited link never breaks the page.

import type { CapabilityId } from "../../../../sdk/ts/src/generated/capabilities.ts";

export const MODULE_IDS = ["hr", "steps", "sleep", "workouts", "history", "goals", "alerts", "integrations"] as const;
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
/** Templates arrive with the next studio step; until then there is one. */
export const TEMPLATES = ["starter"] as const;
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
  tab: PanelTab;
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
    tab: "features",
  };
}

const pick = <T extends string>(list: readonly T[], value: string | null, fallback: T): T =>
  value !== null && (list as readonly string[]).includes(value) ? (value as T) : fallback;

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
  const d = defaultState();
  const m = q.get("m");
  const modules =
    m === null
      ? d.modules
      : MODULE_IDS.filter((id) => m.split(".").includes(id)); // known ids, in the fixed order, once each
  const name = (q.get("name") ?? "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, NAME_MAX);
  const cc = q.get("cc");
  return {
    template: pick(TEMPLATES, q.get("t"), d.template),
    modules,
    theme: pick(THEMES, q.get("th"), d.theme),
    brand: colour(q.get("brand")),
    accent: colour(q.get("accent")),
    background: pick(BACKGROUNDS, q.get("bg"), d.background),
    font: pick(FONTS, q.get("font"), d.font),
    corners: pick(CORNERS, q.get("corners"), d.corners),
    name,
    platform: pick(PLATFORMS, q.get("pf"), d.platform),
    country: cc !== null && (cc === "auto" || countries.includes(cc)) ? cc : d.country,
    tab: pick(PANEL_TABS, q.get("tab"), d.tab),
  };
}

/** The fragment for a state, without the "#". Defaults are left out, so a plain link stays short. */
export function formatState(s: StudioState): string {
  const d = defaultState();
  const q = new URLSearchParams();
  q.set("studio", "");
  if (s.template !== d.template) q.set("t", s.template);
  const mods = MODULE_IDS.filter((id) => s.modules.includes(id));
  if (mods.join(".") !== d.modules.join(".")) q.set("m", mods.join("."));
  if (s.theme !== d.theme) q.set("th", s.theme);
  if (s.brand) q.set("brand", s.brand);
  if (s.accent) q.set("accent", s.accent);
  if (s.background !== d.background) q.set("bg", s.background);
  if (s.font !== d.font) q.set("font", s.font);
  if (s.corners !== d.corners) q.set("corners", s.corners);
  if (s.name) q.set("name", s.name);
  if (s.platform !== d.platform) q.set("pf", s.platform);
  if (s.country !== d.country) q.set("cc", s.country);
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
