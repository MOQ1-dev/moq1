// The studio's layout as one file, moq1.app.json (format: schemas/moq1.app.schema.json). The studio
// writes every key; a file written by hand or by an agent may leave keys out, and they take the
// template's values. fromConfig is a hand-written check that follows the schema key by key (the
// schema file itself is not loaded in the browser; a unit test keeps the two in step). Nothing here
// touches the network or the page.

import type { Lang } from "../lang.ts";
import { COUNTRY_IDS } from "./countries.ts";
import {
  BACKGROUNDS,
  CORNERS,
  FONTS,
  MODULE_IDS,
  NAME_MAX,
  PLATFORMS,
  TEMPLATES,
  THEMES,
  countryFields,
  countryList,
  templateState,
  type StudioState,
} from "./state.ts";

export const CONFIG_SCHEMA = "moq1.app.v1";
export const CONFIG_FILE = "moq1.app.json";
export const CONFIG_MAX_BYTES = 64 * 1024;

export interface AppConfig {
  schema: typeof CONFIG_SCHEMA;
  name: string;
  template: string;
  modules: string[];
  style: {
    theme: string;
    brand: string | null;
    accent: string | null;
    background: string;
    font: string;
    corners: string;
  };
  device: string;
  countries: string[];
  platform: string;
}

/** The state as a config, every key explicit, in the schema's property order. The logo is never in it. */
export function toConfig(s: StudioState, deviceId: string): AppConfig {
  return {
    schema: CONFIG_SCHEMA,
    name: s.name,
    template: s.template,
    modules: [...s.modules],
    style: {
      theme: s.theme,
      brand: s.brand ? `#${s.brand}` : null,
      accent: s.accent ? `#${s.accent}` : null,
      background: s.background,
      font: s.font,
      corners: s.corners,
    },
    device: deviceId,
    countries: countryList(s),
    platform: s.platform,
  };
}

/** The file's text: two-space JSON and a newline. */
export function configText(config: unknown): string {
  return `${JSON.stringify(config, null, 2)}\n`;
}

export type FromConfig = { ok: true; state: StudioState; device: string } | { ok: false; errors: string[] };

const TOP_KEYS = ["$schema", "schema", "name", "template", "modules", "style", "device", "countries", "platform"];
const STYLE_KEYS = ["theme", "brand", "accent", "background", "font", "corners"];
const CONTROL = /[\u0000-\u001f\u007f]/;
const COLOUR = /^#[0-9a-f]{6}$/;
const DEVICE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const show = (v: unknown): string => (typeof v === "string" ? JSON.stringify(v.slice(0, 40)) : String(typeof v === "object" ? JSON.stringify(v)?.slice(0, 40) : v));

/**
 * Check a parsed config against the schema and turn it into a studio state. Keys that are left out take
 * the template's value. The errors are short technical strings that start with the JSON path.
 */
export function fromConfig(json: unknown, knownDevices: readonly string[]): FromConfig {
  const errors: string[] = [];
  if (!isObject(json)) return { ok: false, errors: ["$: must be an object"] };

  for (const k of Object.keys(json)) if (!TOP_KEYS.includes(k)) errors.push(`$.${k}: not allowed`);
  for (const k of ["schema", "template", "device", "platform"]) if (!(k in json)) errors.push(`$.${k}: required`);
  if ("$schema" in json && typeof json["$schema"] !== "string") errors.push("$.$schema: must be a string");
  if ("schema" in json && json.schema !== CONFIG_SCHEMA) errors.push(`$.schema: must be "${CONFIG_SCHEMA}"`);

  const oneOf = (path: string, v: unknown, list: readonly string[]): boolean => {
    if (typeof v === "string" && list.includes(v)) return true;
    errors.push(`${path}: ${show(v)} is not one of ${list.join(", ")}`);
    return false;
  };

  let name: string | undefined;
  if ("name" in json) {
    const v = json.name;
    if (typeof v !== "string") errors.push("$.name: must be a string");
    else if ([...v].length > NAME_MAX) errors.push(`$.name: longer than ${NAME_MAX} characters`);
    else if (CONTROL.test(v)) errors.push("$.name: must not hold control characters");
    else name = v;
  }

  let template: (typeof TEMPLATES)[number] | undefined;
  if ("template" in json && oneOf("$.template", json.template, TEMPLATES)) template = json.template as typeof template;

  let modules: string[] | undefined;
  if ("modules" in json) {
    const v = json.modules;
    if (!Array.isArray(v)) errors.push("$.modules: must be an array");
    else {
      const seen = new Set<string>();
      let good = true;
      v.forEach((m, i) => {
        if (!oneOf(`$.modules[${i}]`, m, MODULE_IDS)) good = false;
        else if (seen.has(m as string)) {
          errors.push(`$.modules[${i}]: duplicate ${show(m)}`);
          good = false;
        } else seen.add(m as string);
      });
      if (good) modules = v as string[];
    }
  }

  const style: Partial<Record<string, string | null>> = {};
  if ("style" in json) {
    const v = json.style;
    if (!isObject(v)) errors.push("$.style: must be an object");
    else {
      for (const k of Object.keys(v)) if (!STYLE_KEYS.includes(k)) errors.push(`$.style.${k}: not allowed`);
      const enums: [string, readonly string[]][] = [
        ["theme", THEMES],
        ["background", BACKGROUNDS],
        ["font", FONTS],
        ["corners", CORNERS],
      ];
      for (const [k, list] of enums) if (k in v && oneOf(`$.style.${k}`, v[k], list)) style[k] = v[k] as string;
      for (const k of ["brand", "accent"]) {
        if (!(k in v)) continue;
        const c = v[k];
        if (c === null || (typeof c === "string" && COLOUR.test(c))) style[k] = c as string | null;
        else errors.push(`$.style.${k}: must be null or a colour like #2f6fed (lower case)`);
      }
    }
  }

  let device: string | undefined;
  if ("device" in json) {
    const v = json.device;
    if (typeof v !== "string" || !DEVICE.test(v)) errors.push("$.device: must be a device id like band-qc-01");
    else if (!knownDevices.includes(v)) errors.push(`$.device: unknown device ${show(v)} (known: ${knownDevices.join(", ")})`);
    else device = v;
  }

  let countries: string[] | undefined;
  if ("countries" in json) {
    const v = json.countries;
    if (!Array.isArray(v)) errors.push("$.countries: must be an array");
    else {
      const seen = new Set<string>();
      let good = true;
      v.forEach((c, i) => {
        if (!oneOf(`$.countries[${i}]`, c, COUNTRY_IDS)) good = false;
        else if (seen.has(c as string)) {
          errors.push(`$.countries[${i}]: duplicate ${show(c)}`);
          good = false;
        } else seen.add(c as string);
      });
      if (good) countries = v as string[];
    }
  }

  let platform: (typeof PLATFORMS)[number] | undefined;
  if ("platform" in json && oneOf("$.platform", json.platform, PLATFORMS)) platform = json.platform as typeof platform;

  if (errors.length || !template || !device) {
    // a hostile key or value must not flood the status line: each error is cut to 160 characters
    const cut = (e: string) => (e.length > 160 ? `${e.slice(0, 159)}…` : e);
    return { ok: false, errors: errors.length ? errors.map(cut) : ["$: incomplete"] };
  }

  // left-out keys take the template's values
  const base = templateState(template);
  const hex = (c: string | null | undefined, fallback: string | null) => (c === undefined ? fallback : c === null ? null : c.slice(1));
  const state: StudioState = {
    ...base,
    modules: modules ? MODULE_IDS.filter((m) => modules.includes(m)) : base.modules,
    theme: (style.theme as StudioState["theme"] | undefined) ?? base.theme,
    brand: hex(style.brand, base.brand),
    accent: hex(style.accent, base.accent),
    background: (style.background as StudioState["background"] | undefined) ?? base.background,
    font: (style.font as StudioState["font"] | undefined) ?? base.font,
    corners: (style.corners as StudioState["corners"] | undefined) ?? base.corners,
    name: (name ?? "").trim(),
    platform: platform ?? base.platform,
    ...(countries ? countryFields(countries) : { country: base.country, more: base.more }),
  };
  return { ok: true, state, device };
}

const LANGUAGE_NAME: Record<Lang, string> = { en: "English", pt: "Brazilian Portuguese", es: "Spanish", fr: "French" };

/** The command that turns the config into an app (run in a clone of the repo). */
export function cliCommand(platform: string): string {
  return `uvx --from . moq1 app new --from ${CONFIG_FILE} --platform ${platform}`;
}

/** The prompt for the builder's agent: plain English (agent material), the config in a fenced block. */
export function agentPrompt(config: AppConfig, lang: Lang): string {
  const planned =
    config.platform === "web"
      ? ""
      : `\n   (For ${config.platform} the CLI says it is planned: build the web app instead and tell me what is planned.)`;
  return [
    "You are helping me build a wellness app on MOQ1.",
    "",
    "1. Clone https://github.com/MOQ1-dev/moq1 (or use your clone) and read AGENTS.md first. Follow its rules.",
    `2. Save the config below as ${CONFIG_FILE} in the root of the clone.`,
    `3. Validate it: uvx --from . moq1 app validate ${CONFIG_FILE}`,
    `4. Build it: ${cliCommand(config.platform)}${planned}`,
    "5. Run the app against the twin and show me.",
    "6. Read docs/agents/studio.md.",
    "7. Check the confidence of every field you rely on and tell me what is simulated.",
    "8. Before the app stores or sends any health data, run the compliance checklist for my countries (the countries list in the config; empty means the strictest defaults).",
    "9. Wellness only: no medical claims.",
    "",
    `Answer me in ${LANGUAGE_NAME[lang]}.`,
    "",
    `${CONFIG_FILE}:`,
    "```json",
    configText(config).trimEnd(),
    "```",
    "",
  ].join("\n");
}
