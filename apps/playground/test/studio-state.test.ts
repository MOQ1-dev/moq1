import { describe, expect, it } from "vitest";
import { CAPABILITIES } from "../../../sdk/ts/src/generated/capabilities.ts";
import { COUNTRIES, COUNTRY_IDS, REGIONS, regionFor } from "../src/studio/countries.ts";
import { STUDIO_TABLES } from "../src/studio/i18n.ts";
import {
  MODULE_IDS,
  defaultState,
  formatState,
  parseState,
  supportedModules,
  textOn,
  wantsStudio,
  type StudioState,
} from "../src/studio/state.ts";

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
      tab: "style",
    };
    const hash = `#${formatState(s)}`;
    expect(parseState(hash, COUNTRY_IDS)).toEqual(s);
  });

  it("keeps an empty module list (m=) apart from the default list", () => {
    const s = { ...defaultState(), modules: [] };
    const hash = formatState(s);
    expect(hash).toContain("m=");
    expect(parseState(`#${hash}`, COUNTRY_IDS).modules).toEqual([]);
  });

  it("drops what it does not know and keeps the order of the module list", () => {
    const s = parseState("#studio&m=sleep.bogus.hr.hr&th=neon&brand=xyz&accent=%23ABCDEF&pf=pager&cc=atlantis&tab=x", COUNTRY_IDS);
    expect(s.modules).toEqual(["hr", "sleep"]);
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
    // capitals only in acronyms and names typed exactly (MOQ1, HR, SpO2, ...): none are used here
    for (const [lang, table] of Object.entries(STUDIO_TABLES)) {
      for (const [key, text] of Object.entries(table)) {
        expect(text.trim(), `${lang}.${key}`).not.toBe("");
        expect(text, `${lang}.${key}`).toBe(text.toLocaleLowerCase());
      }
    }
  });

  it("french has a no-break space before a colon or a semicolon", () => {
    for (const text of Object.values(STUDIO_TABLES.fr)) expect(text).not.toMatch(/ [:;]/);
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
