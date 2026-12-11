import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DEVICE_IDS } from "../../../sdk/ts/src/generated/devices.ts";
import { agentPrompt, androidHumanWords, cliCommand, configText, fromConfig, plannedWords, toConfig } from "../src/studio/config.ts";
import { COUNTRY_IDS } from "../src/studio/countries.ts";
import {
  BACKGROUNDS,
  CORNERS,
  FONTS,
  MODULE_IDS,
  PLATFORMS,
  TEMPLATES,
  THEMES,
  defaultState,
  formatState,
  parseState,
  templateState,
  type StudioState,
} from "../src/studio/state.ts";
import { SAVED_KEY, SAVED_MAX, addSaved, readSaved, writeSaved, type SavedLayout } from "../src/studio/saved.ts";

const schema = JSON.parse(readFileSync(path.resolve(__dirname, "../../../schemas/moq1.app.schema.json"), "utf8"));
const DEVICES = ["band-qc-01", "ring-qc-01"];

describe("the config follows the schema file", () => {
  it("has the same lists as the studio (parity)", () => {
    const p = schema.properties;
    expect(p.template.enum).toEqual([...TEMPLATES]);
    expect(p.modules.items.enum).toEqual([...MODULE_IDS]);
    expect(p.style.properties.theme.enum).toEqual([...THEMES]);
    expect(p.style.properties.background.enum).toEqual([...BACKGROUNDS]);
    expect(p.style.properties.font.enum).toEqual([...FONTS]);
    expect(p.style.properties.corners.enum).toEqual([...CORNERS]);
    expect(p.platform.enum).toEqual([...PLATFORMS]);
    expect(p.countries.items.enum).toEqual([...COUNTRY_IDS]);
    expect(p.name.maxLength).toBe(32);
    expect(p.schema.const).toBe("moq1.app.v1");
    expect(schema.required).toEqual(["schema", "template", "device", "platform"]);
    expect(Object.keys(p)).toEqual(["$schema", "schema", "name", "template", "modules", "style", "device", "countries", "medicalMeasures", "platform"]);
    expect(Object.keys(p.style.properties)).toEqual(["theme", "brand", "accent", "background", "font", "corners"]);
  });

  it("knows the catalog devices", () => {
    for (const d of DEVICES) expect(DEVICE_IDS as readonly string[]).toContain(d);
  });
});

describe("state to config and back", () => {
  it("round-trips every template (every key written, in the schema's order)", () => {
    for (const t of TEMPLATES) {
      const state = { ...templateState(t), name: "my app", platform: "ios" as const, country: "br", more: ["pt"] };
      const config = toConfig(state, "ring-qc-01");
      expect(Object.keys(config), t).toEqual(["schema", "name", "template", "modules", "style", "device", "countries", "platform"]);
      expect(Object.keys(config.style)).toEqual(["theme", "brand", "accent", "background", "font", "corners"]);
      expect(config.countries).toEqual(["br", "pt"]);
      const back = fromConfig(JSON.parse(configText(config)), DEVICES);
      expect(back, t).toEqual({ ok: true, state, device: "ring-qc-01" });
    }
  });

  it("writes colours as #rrggbb or null, no countries for auto, and two-space JSON with a newline", () => {
    const config = toConfig({ ...defaultState(), brand: "ff5500" }, "band-qc-01");
    expect(config.style.brand).toBe("#ff5500");
    expect(config.style.accent).toBeNull();
    expect(config.countries).toEqual([]);
    const text = configText(config);
    expect(text.endsWith("}\n")).toBe(true);
    expect(text).toContain('\n  "schema": "moq1.app.v1",\n');
    expect(text).not.toContain("$schema");
  });

  it("a studio link and its config agree", () => {
    const link = "#studio&t=gym&m=hr.steps&th=night&brand=2f6fed&accent=0f9d8a&bg=tinted&font=mono&corners=sharp&pf=android&cc=br.pt&name=peak";
    const s = parseState(link, COUNTRY_IDS);
    const config = toConfig(s, "band-qc-01");
    expect(config).toMatchObject({ template: "gym", modules: ["hr", "steps"], countries: ["br", "pt"], platform: "android", name: "peak" });
    const back = fromConfig(config, DEVICES);
    expect(back.ok && parseState(`#${formatState(back.state)}`, COUNTRY_IDS)).toEqual(s);
  });
});

describe("what the schema allows", () => {
  const minimal = { schema: "moq1.app.v1", template: "gym", device: "band-qc-01", platform: "web" };

  it("the minimal file is the whole template", () => {
    const r = fromConfig(minimal, DEVICES);
    expect(r).toEqual({ ok: true, state: templateState("gym"), device: "band-qc-01" });
  });

  it("left-out keys take the template's values, given keys win", () => {
    const r = fromConfig({ ...minimal, template: "sleep", style: { theme: "night", brand: null }, modules: [], countries: [] }, DEVICES);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const base = templateState("sleep");
    expect(r.state.theme).toBe("night");
    expect(r.state.brand).toBeNull();
    expect(r.state.accent).toBe(base.accent);
    expect(r.state.font).toBe(base.font);
    expect(r.state.modules).toEqual([]);
    expect(r.state.country).toBe("auto");
  });

  it("accepts $schema, an empty name, a 32-character name, and keeps the modules in the file's order", () => {
    const name = "x".repeat(32);
    const r = fromConfig({ $schema: "../schemas/moq1.app.schema.json", ...minimal, name, modules: ["sleep", "hr"] }, DEVICES);
    expect(r.ok && r.state.name).toBe(name);
    expect(r.ok && r.state.modules).toEqual(["sleep", "hr"]);
    expect(fromConfig({ ...minimal, name: "" }, DEVICES).ok).toBe(true);
  });

  it("accepts every enum value the schema lists", () => {
    const p = schema.properties;
    for (const template of p.template.enum) expect(fromConfig({ ...minimal, template }, DEVICES).ok, template).toBe(true);
    for (const platform of p.platform.enum) expect(fromConfig({ ...minimal, platform }, DEVICES).ok, platform).toBe(true);
    for (const k of ["theme", "background", "font", "corners"]) {
      for (const v of p.style.properties[k].enum) expect(fromConfig({ ...minimal, style: { [k]: v } }, DEVICES).ok, `${k}=${v}`).toBe(true);
    }
    expect(fromConfig({ ...minimal, modules: p.modules.items.enum }, DEVICES).ok).toBe(true);
    expect(fromConfig({ ...minimal, countries: p.countries.items.enum }, DEVICES).ok).toBe(true);
  });
});

describe("what it rejects", () => {
  const minimal = { schema: "moq1.app.v1", template: "gym", device: "band-qc-01", platform: "web" };
  const bad = (json: unknown) => {
    const r = fromConfig(json, DEVICES);
    expect(r.ok).toBe(false);
    return r.ok ? [] : r.errors;
  };

  it("not an object, missing required keys, wrong schema, extra keys", () => {
    expect(bad(null)).toEqual(["$: must be an object"]);
    expect(bad([])).toEqual(["$: must be an object"]);
    expect(bad("x")).toEqual(["$: must be an object"]);
    expect(bad({})).toEqual(["$.schema: required", "$.template: required", "$.device: required", "$.platform: required"]);
    expect(bad({ ...minimal, schema: "moq1.app.v2" })).toEqual(['$.schema: must be "moq1.app.v1"']);
    expect(bad({ ...minimal, extra: 1 })).toEqual(["$.extra: not allowed"]);
    expect(bad({ ...minimal, style: { shadow: "deep" } })).toEqual(["$.style.shadow: not allowed"]);
    expect(bad({ ...minimal, $schema: 3 })).toEqual(["$.$schema: must be a string"]);
  });

  it("bad enums and types name their path", () => {
    expect(bad({ ...minimal, template: "bank" })[0]).toMatch(/^\$\.template: "bank" is not one of/);
    expect(bad({ ...minimal, platform: "tv" })[0]).toMatch(/^\$\.platform:/);
    expect(bad({ ...minimal, style: { theme: "neon" } })[0]).toMatch(/^\$\.style\.theme:/);
    expect(bad({ ...minimal, style: 3 })).toEqual(["$.style: must be an object"]);
    expect(bad({ ...minimal, modules: "hr" })).toEqual(["$.modules: must be an array"]);
    expect(bad({ ...minimal, modules: ["hr", "bp"] })[0]).toMatch(/^\$\.modules\[1\]:/);
    expect(bad({ ...minimal, countries: ["br", "xx"] })[0]).toMatch(/^\$\.countries\[1\]:/);
  });

  it("duplicates in the lists", () => {
    expect(bad({ ...minimal, modules: ["hr", "hr"] })).toEqual(['$.modules[1]: duplicate "hr"']);
    expect(bad({ ...minimal, countries: ["br", "pt", "br"] })).toEqual(['$.countries[2]: duplicate "br"']);
  });

  it("colours: lower-case #rrggbb or null only", () => {
    for (const c of ["2f6fed", "#2F6FED", "#fff", "#2f6fedaa", 3, ""]) {
      expect(bad({ ...minimal, style: { brand: c } })[0], String(c)).toMatch(/^\$\.style\.brand:/);
    }
    expect(bad({ ...minimal, style: { accent: "red" } })[0]).toMatch(/^\$\.style\.accent:/);
    expect(fromConfig({ ...minimal, style: { brand: "#2f6fed", accent: null } }, DEVICES).ok).toBe(true);
  });

  it("name: a string, at most 32 characters, no control characters", () => {
    expect(bad({ ...minimal, name: 3 })).toEqual(["$.name: must be a string"]);
    expect(bad({ ...minimal, name: "x".repeat(33) })).toEqual(["$.name: longer than 32 characters"]);
    expect(bad({ ...minimal, name: "a\nb" })).toEqual(["$.name: must not hold control characters"]);
    expect(bad({ ...minimal, name: "a\u007fb" })).toEqual(["$.name: must not hold control characters"]);
    // 32 characters outside the basic plane still count as 32
    expect(fromConfig({ ...minimal, name: "\u{1f4aa}".repeat(32) }, DEVICES).ok).toBe(true);
  });

  it("device: the id's shape and a device this page knows", () => {
    expect(bad({ ...minimal, device: "Band QC" })[0]).toMatch(/^\$\.device: must be a device id/);
    expect(bad({ ...minimal, device: 3 })[0]).toMatch(/^\$\.device: must be a device id/);
    expect(bad({ ...minimal, device: "watch-zz-09" })[0]).toMatch(/^\$\.device: unknown device "watch-zz-09"/);
  });

  it("reports every error at once", () => {
    expect(bad({ ...minimal, template: "x", platform: "y", extra: 1 })).toHaveLength(3);
  });
});

describe("the agent prompt and the command", () => {
  const config = toConfig({ ...templateState("gym"), country: "br", more: ["pt"] }, "band-qc-01");
  const LANGS = ["en", "pt", "es", "fr"] as const;

  it("has the steps in order, names the rules and holds the config in a fenced block (every language)", () => {
    for (const lang of LANGS) {
      const p = agentPrompt(config, lang);
      const at = (s: string) => p.indexOf(s);
      expect(p, lang).toContain("AGENTS.md");
      expect(at("https://github.com/MOQ1-dev/moq1"), lang).toBeGreaterThan(-1);
      expect(at("docs/agents/studio.md"), lang).toBeGreaterThan(at("https://github.com/MOQ1-dev/moq1"));
      expect(at("uvx --from . moq1 app validate moq1.app.json"), lang).toBeGreaterThan(at("docs/agents/studio.md"));
      expect(at("--platform web"), lang).toBeGreaterThan(at("app validate"));
      expect(at("--no-run"), lang).toBeGreaterThan(at("--platform web"));
      expect(at("npx --yes npm@10 ci"), lang).toBeGreaterThan(at("--no-run"));
      expect(p, lang).toContain("npm --version");
      expect(p, lang).toContain(`\`\`\`json\n${configText(config).trimEnd()}\n\`\`\``);
      expect(p, lang).toContain(cliCommand());
      expect(p, lang).not.toContain("--platform ios");
      expect(p, lang).not.toContain(plannedWords(lang));
      // nine numbered steps, then the answer line, then the config
      expect(p.match(/^\d\. /gm), lang).toHaveLength(9);
      expect(at("9. "), lang).toBeLessThan(at("```json"));
    }
  });

  it("is written in the page's language and asks the agent to answer in the builder's own", () => {
    expect(agentPrompt(config, "en")).toContain("answer me in my language");
    expect(agentPrompt(config, "pt")).toContain("responda na minha língua");
    expect(agentPrompt(config, "es")).toContain("respóndeme en mi idioma");
    expect(agentPrompt(config, "fr")).toContain("réponds-moi dans ma langue");
    expect(agentPrompt(config, "pt")).toContain("só bem-estar");
    expect(agentPrompt(config, "fr")).toContain("bien-être uniquement :");
  });

  it("is all lowercase prose: only MOQ1, AGENTS.md, file names and commands keep their case", () => {
    for (const lang of LANGS) {
      const prose = agentPrompt(config, lang)
        .split("```json")[0]
        ?.replace(/AGENTS\.md|MOQ1(-dev)?|`[^`]*`|\S*\/\S*|uvx --from \S+ moq1 app \w+ (--\w+ \S+ )*\S+|npx --yes \S+ ci|--[a-z-]+|moq1\.app\.json/g, "");
      expect(prose, lang).toBe((prose as string).toLocaleLowerCase());
    }
  });

  it("ios keeps the web command and adds a sentence: the ios app is planned", () => {
    for (const lang of LANGS) {
      const p = agentPrompt({ ...config, platform: "ios" }, lang);
      expect(p, lang).toContain(plannedWords(lang));
      expect(p, lang).toContain("--platform web");
      expect(p, lang).not.toContain("--platform ios");
      expect(p, lang).not.toContain("docs/agents/android.md");
      expect(p, lang).toContain('"platform": "ios"'); // the file keeps its platform
    }
  });

  it("android: generates with --platform android, reads android.md and says what only the human can do", () => {
    for (const lang of LANGS) {
      const p = agentPrompt({ ...config, platform: "android" }, lang);
      const at = (s: string) => p.indexOf(s);
      expect(p, lang).toContain("--platform android");
      expect(p, lang).not.toContain("--platform web");
      expect(p, lang).not.toContain(plannedWords(lang));
      expect(p, lang).not.toContain("npm --version"); // no npm in the android route
      expect(at("docs/agents/android.md"), lang).toBeGreaterThan(at("docs/agents/studio.md"));
      expect(at("--platform android"), lang).toBeGreaterThan(at("app validate"));
      expect(p, lang).toContain(androidHumanWords(lang));
      expect(p, lang).toContain(`"platform": "android"`);
      expect(p.match(/^\d\. /gm), lang).toHaveLength(9);
    }
  });

  it("the command builds the web app, or the android app for an android config", () => {
    expect(cliCommand()).toBe("uvx --from . moq1 app new --from moq1.app.json --platform web");
    expect(cliCommand("ios")).toBe(cliCommand());
    expect(cliCommand("android")).toBe("uvx --from . moq1 app new --from moq1.app.json --platform android");
  });
});

describe("the screen order", () => {
  const minimal = { schema: "moq1.app.v1", template: "gym", device: "band-qc-01", platform: "web" };

  it("fromConfig keeps the file's order and toConfig writes the state's", () => {
    const r = fromConfig({ ...minimal, modules: ["sleep", "alerts", "hr"] }, DEVICES);
    expect(r.ok && r.state.modules).toEqual(["sleep", "alerts", "hr"]);
    if (!r.ok) return;
    expect(toConfig(r.state, "band-qc-01").modules).toEqual(["sleep", "alerts", "hr"]);
  });

  it("a state in any order survives state -> config -> file text -> state", () => {
    const state = { ...templateState("gym"), modules: ["clients", "hr", "zones"] as StudioState["modules"] };
    const back = fromConfig(JSON.parse(configText(toConfig(state, "band-qc-01"))), DEVICES);
    expect(back.ok && back.state.modules).toEqual(["clients", "hr", "zones"]);
  });

  it("a file without modules takes the template's order", () => {
    const r = fromConfig(minimal, DEVICES);
    expect(r.ok && r.state.modules).toEqual(templateState("gym").modules);
  });
});

describe("config errors and names", () => {
  const base = { schema: "moq1.app.v1", template: "gym", device: "band-qc-01", platform: "web" };
  it("cuts each error to 160 characters", () => {
    const r = fromConfig({ ...base, ["k".repeat(5000)]: 1 }, DEVICES);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors).toHaveLength(1);
      expect(r.errors[0]).toHaveLength(160);
      expect(r.errors[0]?.endsWith("…")).toBe(true);
    }
  });
  it("trims the name and counts only valid duplicates", () => {
    const r = fromConfig({ ...base, name: "  my app  " }, DEVICES);
    expect(r.ok && r.state.name).toBe("my app");
    const d = fromConfig({ ...base, modules: ["nope", "hr", "hr"] }, DEVICES);
    expect(d.ok).toBe(false);
    if (!d.ok) expect(d.errors.filter((e) => e.includes("duplicate"))).toHaveLength(1);
  });
});

describe("saved layouts", () => {
  const ok = () => true;
  const item = (n: number, config: unknown = {}): SavedLayout => ({
    id: `id${n}`,
    name: `layout ${n}`,
    savedAt: new Date(Date.UTC(2026, 0, 1, 0, n)).toISOString(),
    config,
  });
  const fake = (initial: string | null = null) => {
    const data = new Map<string, string>(initial === null ? [] : [[SAVED_KEY, initial]]);
    return {
      data,
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
    };
  };

  it("writes {v: 1, items} under the key and reads it back newest first", () => {
    const s = fake();
    expect(writeSaved(s, [item(1), item(2)])).toBe(true);
    expect(JSON.parse(s.data.get(SAVED_KEY) as string)).toMatchObject({ v: 1, items: [{ id: "id1" }, { id: "id2" }] });
    const r = readSaved(s, ok);
    expect(r.ok && r.items.map((i) => i.id)).toEqual(["id2", "id1"]);
  });

  it("keeps at most 20 and says when the oldest fell off", () => {
    let items: SavedLayout[] = [];
    let dropped = false;
    for (let n = 1; n <= SAVED_MAX; n++) ({ items, dropped } = addSaved(items, item(n)));
    expect(items).toHaveLength(20);
    expect(dropped).toBe(false);
    ({ items, dropped } = addSaved(items, item(21)));
    expect(dropped).toBe(true);
    expect(items).toHaveLength(20);
    expect(items[0]?.id).toBe("id21");
    expect(items.map((i) => i.id)).not.toContain("id1");
  });

  it("skips invalid items, broken JSON and other versions", () => {
    const good = item(1);
    const raw = JSON.stringify({ v: 1, items: [good, { id: 1 }, null, { ...item(2), savedAt: "yesterday" }, item(3, "bad")] });
    const r = readSaved(fake(raw), (c) => c !== "bad");
    expect(r.ok && r.items.map((i) => i.id)).toEqual(["id1"]);
    expect(readSaved(fake("{not json"), ok)).toEqual({ ok: true, items: [] });
    expect(readSaved(fake(JSON.stringify({ v: 2, items: [item(1)] })), ok)).toEqual({ ok: true, items: [] });
    expect(readSaved(fake(), ok)).toEqual({ ok: true, items: [] });
  });

  it("a write keeps stored items that no longer validate, and caps only the valid ones", () => {
    const bad = item(3, "bad");
    const s = fake(JSON.stringify({ v: 1, items: [item(1), bad, { id: 1 }, null] }));
    const valid = (c: unknown) => c !== "bad";
    const many = Array.from({ length: SAVED_MAX + 3 }, (_, n) => item(n + 10));
    expect(writeSaved(s, many, valid)).toBe(true);
    const stored = JSON.parse(s.data.get(SAVED_KEY) as string).items as unknown[];
    expect(stored).toHaveLength(SAVED_MAX + 3);
    expect(stored.slice(SAVED_MAX)).toEqual([bad, { id: 1 }, null]);
    const r = readSaved(s, valid);
    expect(r.ok && r.items).toHaveLength(SAVED_MAX);
    // a delete (write of the remaining valid items) keeps them too
    expect(writeSaved(s, [], valid)).toBe(true);
    expect(JSON.parse(s.data.get(SAVED_KEY) as string).items).toEqual([bad, { id: 1 }, null]);
  });

  it("a browser that refuses is reported, never thrown", () => {
    const refuse = {
      getItem: () => {
        throw new Error("denied");
      },
      setItem: () => {
        throw new Error("denied");
      },
    };
    expect(readSaved(refuse, ok)).toEqual({ ok: false });
    expect(readSaved(null, ok)).toEqual({ ok: false });
    expect(writeSaved(refuse, [item(1)])).toBe(false);
    expect(writeSaved(null, [item(1)])).toBe(false);
  });
});
