import { describe, expect, it } from "vitest";
import { CAPABILITIES } from "../../../sdk/ts/src/generated/capabilities.ts";
import { COUNTRIES, COUNTRY_IDS, REGIONS, regionFor } from "../src/studio/countries.ts";
import { BUILD_TABLES } from "../src/studio/build-i18n.ts";
import { STUDIO_TABLES } from "../src/studio/i18n.ts";
import {
  MODULE_IDS,
  TEMPLATES,
  defaultState,
  formatState,
  countryList,
  parseState,
  pickCountry,
  supportedModules,
  templateState,
  textOn,
  wantsStudio,
  type ModuleId,
  type StudioState,
} from "../src/studio/state.ts";
import { TEMPLATE_DEFS, TEMPLATE_ORDER, hex6, type TemplateDef } from "../src/studio/templates.ts";

describe("studio state in the fragment", () => {
  it("a bare #studio opens the defaults, and the defaults write a bare #studio", () => {
    expect(wantsStudio("#studio")).toBe(true);
    expect(wantsStudio("#other")).toBe(false);
    expect(wantsStudio("")).toBe(false);
    expect(parseState("#studio", COUNTRY_IDS)).toEqual(defaultState());
    expect(formatState(defaultState())).toBe("studio");
  });

  it("round-trips every field", () => {
    const s: StudioState = {
      template: "starter",
      modules: ["hr", "sleep", "integrations"],
      theme: "night",
      brand: "ff5500",
      accent: "0a0b0c",
      background: "gradient",
      font: "mono",
      corners: "sharp",
      name: "peak pulse & co",
      platform: "ios",
      country: "br",
      more: ["pt", "us-ca"],
      tab: "style",
    };
    const hash = `#${formatState(s)}`;
    expect(hash).toContain("cc=br.pt.us-ca");
    expect(parseState(hash, COUNTRY_IDS)).toEqual(s);
  });

  it("reads the country list: an old single value still works, unknown ids and repeats are dropped", () => {
    expect(parseState("#studio&cc=pt", COUNTRY_IDS)).toMatchObject({ country: "pt", more: [] });
    expect(parseState("#studio&cc=br.nope.pt.br", COUNTRY_IDS)).toMatchObject({ country: "br", more: ["pt"] });
    expect(parseState("#studio&cc=auto", COUNTRY_IDS)).toMatchObject({ country: "auto", more: [] });
    expect(parseState("#studio&cc=nope.", COUNTRY_IDS)).toMatchObject({ country: "auto", more: [] });
  });

  it("the footer picker makes a country the first and keeps the others; auto clears", () => {
    const s: StudioState = { ...defaultState(), country: "br", more: ["pt"] };
    expect(pickCountry(s, "es")).toEqual({ country: "es", more: ["br", "pt"] });
    expect(pickCountry(s, "pt")).toEqual({ country: "pt", more: ["br"] });
    expect(pickCountry(s, "br")).toEqual({ country: "br", more: ["pt"] });
    expect(pickCountry(s, "auto")).toEqual({ country: "auto", more: [] });
    expect(pickCountry(defaultState(), "fr")).toEqual({ country: "fr", more: [] });
    expect(countryList(s)).toEqual(["br", "pt"]);
    expect(countryList(defaultState())).toEqual([]);
  });

  it("keeps an empty module list (m=) apart from the default list", () => {
    const s = { ...defaultState(), modules: [] };
    const hash = formatState(s);
    expect(hash).toContain("m=");
    expect(parseState(`#${hash}`, COUNTRY_IDS).modules).toEqual([]);
  });

  it("the order of m is the screen order: it round-trips, and only a changed order or set writes m", () => {
    const s: StudioState = { ...defaultState(), modules: ["sleep", "alerts", "hr"] };
    const hash = formatState(s);
    expect(hash).toContain("m=sleep.alerts.hr");
    expect(parseState(`#${hash}`, COUNTRY_IDS).modules).toEqual(["sleep", "alerts", "hr"]);
    // the same set in the template's own order writes nothing; a swap writes it
    const base = templateState("gym");
    expect(formatState(base)).toBe("studio&t=gym");
    const swapped = { ...base, modules: [base.modules[1], base.modules[0], ...base.modules.slice(2)] as StudioState["modules"] };
    expect(formatState(swapped)).toContain("m=");
    expect(parseState(`#${formatState(swapped)}`, COUNTRY_IDS)).toEqual(swapped);
    // a template's default order is the fixed one (MODULE_IDS order)
    for (const id of TEMPLATE_ORDER) {
      const m = templateState(id).modules;
      expect(m, id).toEqual(MODULE_IDS.filter((x) => m.includes(x)));
    }
  });

  it("drops what it does not know and keeps the order of the module list", () => {
    const s = parseState("#studio&m=sleep.bogus.hr.hr&th=neon&brand=xyz&accent=%23ABCDEF&pf=pager&cc=atlantis&tab=x", COUNTRY_IDS);
    expect(s.modules).toEqual(["sleep", "hr"]);
    expect(s.theme).toBe("clear");
    expect(s.brand).toBeNull();
    expect(s.accent).toBe("abcdef");
    expect(s.platform).toBe("web");
    expect(s.country).toBe("auto");
    expect(s.tab).toBe("features");
  });

  it("cuts the app name to its limit and strips control characters", () => {
    const s = parseState(`#studio&name=${encodeURIComponent("a\u0007b" + "x".repeat(80))}`, COUNTRY_IDS);
    expect(s.name.startsWith("ab")).toBe(true);
    expect(s.name.length).toBe(32);
  });
});

describe("templates in the state", () => {
  it("every id in the picker order has a loaded definition, and every loaded definition is in the order", () => {
    for (const id of TEMPLATE_ORDER) expect(TEMPLATE_DEFS.has(id), id).toBe(true);
    expect([...TEMPLATE_DEFS.keys()].sort()).toEqual([...TEMPLATE_ORDER].sort());
    expect(TEMPLATES).toEqual(["starter", ...TEMPLATE_ORDER]);
  });

  it("a template's state has its modules and its brand's look", () => {
    for (const id of TEMPLATE_ORDER) {
      const def = TEMPLATE_DEFS.get(id) as TemplateDef;
      const s = templateState(id);
      expect(s.template).toBe(id);
      expect(s.modules, id).toEqual(MODULE_IDS.filter((m) => def.modules.includes(m)));
      expect(s.modules.length, id).toBe(def.modules.length);
      expect(s.theme, id).toBe(def.brand.theme ?? "clear");
      expect(s.brand, id).toBe(hex6(def.brand.colors?.primary));
      expect(s.accent, id).toBe(hex6(def.brand.colors?.accent));
      expect(s.background, id).toBe(def.background);
      expect(s.font, id).toBe(def.brand.font ?? "inter");
      expect(s.corners, id).toBe(def.brand.corners ?? "rounded");
      expect(s.platform).toBe("web");
      expect(s.country).toBe("auto");
    }
  });

  it("#studio&t=gym is the gym template with defaults for the rest, and writes back as exactly that", () => {
    expect(parseState("#studio&t=gym", COUNTRY_IDS)).toEqual(templateState("gym"));
    expect(formatState(templateState("gym"))).toBe("studio&t=gym");
    for (const id of TEMPLATE_ORDER) {
      expect(formatState(templateState(id))).toBe(`studio&t=${id}`);
      expect(parseState(`#studio&t=${id}`, COUNTRY_IDS)).toEqual(templateState(id));
    }
  });

  it("overrides on top of a template round-trip", () => {
    const base = templateState("gym");
    const s: StudioState = { ...base, brand: null, theme: "clear", modules: ["hr"], country: "br" };
    const hash = formatState(s);
    expect(hash).toContain("t=gym");
    expect(hash).toContain("brand=-");
    expect(parseState(`#${hash}`, COUNTRY_IDS)).toEqual(s);
    expect(parseState("#studio&t=gym&brand=-", COUNTRY_IDS).brand).toBeNull();
  });

  it("an unknown template falls back to the starter", () => {
    expect(parseState("#studio&t=nope", COUNTRY_IDS)).toEqual(defaultState());
    expect(parseState("#studio&t=", COUNTRY_IDS)).toEqual(defaultState());
  });

  it("every template module is a known module that both catalog devices can feed", () => {
    for (const def of TEMPLATE_DEFS.values()) {
      for (const m of def.modules) {
        expect((MODULE_IDS as readonly string[]).includes(m), `${def.id}/${m}`).toBe(true);
        for (const [device, caps] of Object.entries(CAPABILITIES)) {
          expect(supportedModules(caps).has(m as ModuleId), `${def.id}/${m} on ${device}`).toBe(true);
        }
      }
      for (const k of def.keyWidgets) expect(def.modules, `${def.id} key widget ${k}`).toContain(k);
    }
  });
});

describe("modules and devices", () => {
  it("both devices of the catalog feed every module (the switches start enabled)", () => {
    for (const caps of Object.values(CAPABILITIES)) {
      expect([...supportedModules(caps)]).toEqual([...MODULE_IDS]);
    }
  });

  it("a device without heart rate loses the heart-rate modules", () => {
    const caps = { ...CAPABILITIES["band-qc-01"], live_heart_rate: { ...CAPABILITIES["band-qc-01"].live_heart_rate, available: false } };
    const got = supportedModules(caps);
    expect(got.has("hr")).toBe(false);
    expect(got.has("workouts")).toBe(false);
    expect(got.has("steps")).toBe(true);
  });
});

describe("countries and compliance", () => {
  it("every country points at a region of regions.json or at the strictest defaults", () => {
    const ids = new Set(REGIONS.regions.map((r) => r.id));
    for (const c of COUNTRIES) {
      expect(c.region === "unknown" || ids.has(c.region), c.id).toBe(true);
      expect(() => new Intl.NumberFormat(c.locale)).not.toThrow();
    }
    expect(regionFor("unknown")).toBe(REGIONS.strictest);
    expect(regionFor("br").regimes.map((r) => r.id)).toEqual(["br-lgpd"]);
  });

  it("every regime page exists in docs/compliance", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const dir = path.resolve(__dirname, "../../../docs/compliance");
    for (const r of REGIONS.regions) for (const g of r.regimes) expect(fs.existsSync(path.join(dir, g.page)), g.page).toBe(true);
  });
});

describe("studio strings", () => {
  it("are lowercase and filled in all four languages", () => {
    // capitals only in MOQ1 and the acronyms JSON, KB and HRV
    const all: [string, Record<string, Record<string, string>>][] = [
      ["studio", STUDIO_TABLES],
      ["build", BUILD_TABLES],
    ];
    for (const [name, tables] of all) {
      for (const [lang, table] of Object.entries(tables)) {
        for (const [key, text] of Object.entries(table)) {
          expect(text.trim(), `${name} ${lang}.${key}`).not.toBe("");
          const plain = text.replace(/\b(MOQ1|JSON|KB|HRV)\b/g, (w) => w.toLocaleLowerCase());
          expect(plain, `${name} ${lang}.${key}`).toBe(plain.toLocaleLowerCase());
        }
      }
    }
  });

  it("the two tables share no key, and the studio's no longer holds the privacy block or the view switch", () => {
    const studio = Object.keys(STUDIO_TABLES.en);
    for (const key of Object.keys(BUILD_TABLES.en)) expect(studio, key).not.toContain(key);
    for (const key of studio) expect(key, key).not.toMatch(/^compliance|^tabStudio$|^tabAppView$|^appTabsAria$/);
    for (const lang of ["en", "pt", "es", "fr"] as const) {
      expect(Object.keys(STUDIO_TABLES[lang]).sort(), lang).toEqual(studio.sort());
      expect(Object.keys(BUILD_TABLES[lang]).sort(), lang).toEqual(Object.keys(BUILD_TABLES.en).sort());
    }
  });

  it("the corner labels differ in every language: sharp, slightly rounded, very rounded", () => {
    for (const lang of ["en", "pt", "es", "fr"] as const) {
      const t = STUDIO_TABLES[lang];
      expect(new Set([t.corners_sharp, t.corners_rounded, t.corners_round]).size, lang).toBe(3);
      expect(t.corners_round, lang).not.toContain(t.corners_rounded);
    }
    expect(STUDIO_TABLES.en.corners_rounded).toBe("slightly rounded");
    expect(STUDIO_TABLES.pt.corners_round).toBe("bem arredondados");
    expect(STUDIO_TABLES.es.corners_sharp).toBe("rectas");
    expect(STUDIO_TABLES.fr.corners_round).toBe("très arrondis");
  });

  it("every move and order string says the module's name, in four languages", () => {
    for (const lang of ["en", "pt", "es", "fr"] as const) {
      const t = STUDIO_TABLES[lang];
      for (const key of ["moveUp", "moveDown", "moved"] as const) expect(t[key], `${lang}.${key}`).toContain("{name}");
      expect(t.moved, lang).toContain("{n}");
      expect(t.moved, lang).toContain("{total}");
    }
  });

  it("french has a no-break space before a colon or a semicolon", () => {
    for (const text of [...Object.values(STUDIO_TABLES.fr), ...Object.values(BUILD_TABLES.fr)]) expect(text).not.toMatch(/ [:;]/);
  });
});

describe("heart-rate zones", () => {
  it("start exactly at 50, 60, 70, 80 and 90% of the maximum (no floating-point slip)", async () => {
    const { zoneOf } = await import("../src/studio/cards.ts");
    expect(zoneOf(94, 190)).toBe(0);
    expect(zoneOf(95, 190)).toBe(1);
    expect(zoneOf(113, 190)).toBe(1);
    expect(zoneOf(114, 190)).toBe(2);
    expect(zoneOf(133, 190)).toBe(3);
    expect(zoneOf(152, 190)).toBe(4);
    expect(zoneOf(171, 190)).toBe(5);
    expect(zoneOf(230, 190)).toBe(5);
  });
});

describe("text on a brand colour", () => {
  it("picks the readable one", () => {
    expect(textOn("ffffff")).toBe("#000000");
    expect(textOn("000000")).toBe("#ffffff");
    expect(textOn("1d4ed8")).toBe("#ffffff");
    expect(textOn("ffdd00")).toBe("#000000");
  });
});
