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
    // the file's order is the screen order; a file that leaves modules out takes the template's
    modules: modules ? ([...modules] as StudioState["modules"]) : base.modules,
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

/**
 * The command that turns the config into an app (run in the root of a clone of the repo). It always
 * says `--platform web`: android and ios are planned, and the command for them builds nothing. The
 * config file keeps the builder's platform.
 */
export function cliCommand(): string {
  return `uvx --from . moq1 app new --from ${CONFIG_FILE} --platform web`;
}

const VALIDATE = `uvx --from . moq1 app validate ${CONFIG_FILE}`;
const REPO = "https://github.com/MOQ1-dev/moq1";

interface PromptWords {
  /** the first line */
  intro: string;
  /** the numbered steps; the fifth carries the planned-platform sentence when there is one */
  steps: (cli: string) => string[];
  /** said after step 5 when the config's platform is android or ios */
  planned: string;
  /** the last sentence: answer in the builder's own language */
  answer: string;
}

// The prompt is written in the page's language, all lowercase (house style): MOQ1, AGENTS.md, file names
// and commands stay as typed. It asks the agent to answer in the language the builder writes in.
const PROMPTS: Record<Lang, PromptWords> = {
  en: {
    intro: "you are helping me build a wellness app on MOQ1.",
    steps: (cli) => [
      `clone ${REPO} (or use your clone) and work in the root of the clone. read AGENTS.md and follow its rules.`,
      "read docs/agents/studio.md before building.",
      `save the config below as ${CONFIG_FILE} in the root of the clone.`,
      `validate it: ${VALIDATE}`,
      `build and run it: ${cli} (it starts the twin and the app; if you cannot keep a server running in the foreground, add --no-run and run the commands it prints). use npm 10: if \`npm --version\` says 11, install with npx --yes npm@10 ci.`,
      "tell me which modules are preview only (the command lists them) and what is simulated.",
      "check the confidence of every field you rely on.",
      "before the app stores or sends health data, run the compliance checklist for my countries (the countries list in the config; an empty list means the strictest defaults).",
      "wellness only: no medical claims.",
    ],
    planned: "(phone apps are planned: build the web app now and tell me so.)",
    answer: "answer me in my language (the language i write to you in).",
  },
  pt: {
    intro: "você está me ajudando a construir um app de bem-estar no MOQ1.",
    steps: (cli) => [
      `clone ${REPO} (ou use o seu clone) e trabalhe na raiz do clone. leia o AGENTS.md e siga as regras dele.`,
      "leia docs/agents/studio.md antes de construir.",
      `salve a config abaixo como ${CONFIG_FILE} na raiz do clone.`,
      `valide: ${VALIDATE}`,
      `construa e rode: ${cli} (ele sobe o gêmeo e o app; se você não consegue manter um servidor rodando em primeiro plano, acrescente --no-run e rode os comandos que ele imprime). use o npm 10: se \`npm --version\` disser 11, instale com npx --yes npm@10 ci.`,
      "diga quais módulos são só prévia (o comando lista) e o que é simulado.",
      "confira a confiança de cada campo em que você se apoiar.",
      "antes de o app guardar ou enviar dados de saúde, rode o checklist de conformidade para os meus países (a lista countries da config; lista vazia quer dizer os padrões mais rígidos).",
      "só bem-estar: nada de alegações médicas.",
    ],
    planned: "(apps de celular estão planejados: construa o app web agora e me avise.)",
    answer: "responda na minha língua (a língua em que eu escrevo para você).",
  },
  es: {
    intro: "me estás ayudando a construir una app de bienestar en MOQ1.",
    steps: (cli) => [
      `clona ${REPO} (o usa tu clon) y trabaja en la raíz del clon. lee AGENTS.md y sigue sus reglas.`,
      "lee docs/agents/studio.md antes de construir.",
      `guarda la config de abajo como ${CONFIG_FILE} en la raíz del clon.`,
      `valídala: ${VALIDATE}`,
      `constrúyela y ejecútala: ${cli} (arranca el gemelo y la app; si no puedes mantener un servidor en primer plano, añade --no-run y ejecuta los comandos que imprime). usa npm 10: si \`npm --version\` dice 11, instala con npx --yes npm@10 ci.`,
      "dime qué módulos son solo vista previa (el comando los lista) y qué está simulado.",
      "comprueba la confianza de cada campo en el que te apoyes.",
      "antes de que la app guarde o envíe datos de salud, ejecuta la lista de cumplimiento para mis países (la lista countries de la config; una lista vacía significa los valores más estrictos).",
      "solo bienestar: sin afirmaciones médicas.",
    ],
    planned: "(las apps de móvil están planificadas: construye ahora la app web y dímelo.)",
    answer: "respóndeme en mi idioma (el idioma en el que te escribo).",
  },
  fr: {
    intro: "tu m'aides à construire une app de bien-être sur MOQ1.",
    steps: (cli) => [
      `clone ${REPO} (ou utilise ton clone) et travaille à la racine du clone. lis AGENTS.md et suis ses règles.`,
      "lis docs/agents/studio.md avant de construire.",
      `enregistre la config ci-dessous sous le nom ${CONFIG_FILE} à la racine du clone.`,
      `valide-la : ${VALIDATE}`,
      `construis-la et lance-la : ${cli} (elle démarre le jumeau et l'app ; si tu ne peux pas garder un serveur au premier plan, ajoute --no-run et lance les commandes qu'elle affiche). utilise npm 10 : si \`npm --version\` indique 11, installe avec npx --yes npm@10 ci.`,
      "dis-moi quels modules sont en aperçu seulement (la commande les liste) et ce qui est simulé.",
      "vérifie la confiance de chaque champ sur lequel tu t'appuies.",
      "avant que l'app enregistre ou envoie des données de santé, lance la liste de conformité pour mes pays (la liste countries de la config ; une liste vide veut dire les réglages les plus stricts).",
      "bien-être uniquement : aucune allégation médicale.",
    ],
    planned: "(les apps pour téléphone sont prévues : construis l'app web maintenant et dis-le-moi.)",
    answer: "réponds-moi dans ma langue (celle dans laquelle je t'écris).",
  },
};

// french puts a no-break space before ":" and ";" (only the prose: the config's JSON is left alone)
const spaced = (lang: Lang, s: string): string => (lang === "fr" ? s.replace(/ ([:;])/g, " $1") : s);

/** The sentence the prompt adds for android and ios (the tests look for it). */
export const plannedWords = (lang: Lang): string => spaced(lang, PROMPTS[lang].planned);

/**
 * The prompt for the builder's agent: written in the page's language, all lowercase, nine steps in
 * order, an instruction to answer in the builder's own language, then the config in a fenced block.
 */
export function agentPrompt(config: AppConfig, lang: Lang): string {
  const w = PROMPTS[lang];
  const prose = (s: string) => spaced(lang, s);
  const steps = w.steps(cliCommand()).map((s, i) => {
    const extra = i === 4 && config.platform !== "web" ? `\n   ${w.planned}` : "";
    return prose(`${i + 1}. ${s}${extra}`);
  });
  return [
    prose(w.intro),
    "",
    ...steps,
    "",
    prose(w.answer),
    "",
    `${CONFIG_FILE}:`,
    "```json",
    configText(config).trimEnd(),
    "```",
    "",
  ].join("\n");
}
