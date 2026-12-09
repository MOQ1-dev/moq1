import { describe, expect, it } from "vitest";
import { STRINGS, tr, type Key } from "../src/i18n.ts";
import { detectLang, htmlLang, LANGS, nextLang } from "../src/lang.ts";

describe("detectLang", () => {
  it("?lang= wins over the browser languages", () => {
    expect(detectLang("?lang=fr", ["pt-BR"])).toBe("fr");
    expect(detectLang("?device=x&lang=PT-br", ["en"])).toBe("pt");
  });
  it("uses the first supported browser language, else English", () => {
    expect(detectLang("", ["de-DE", "es-MX", "fr"])).toBe("es");
    expect(detectLang("", ["de", "ja"])).toBe("en");
    expect(detectLang("", [])).toBe("en");
  });
  it("ignores an unsupported ?lang=", () => {
    expect(detectLang("?lang=de", ["fr"])).toBe("fr");
  });
  it("cycles through the four languages and labels PT as pt-BR", () => {
    expect(LANGS.map((_, i) => nextLang(LANGS[i] as (typeof LANGS)[number]))).toEqual(["pt", "es", "fr", "en"]);
    expect(htmlLang("pt")).toBe("pt-BR");
    expect(htmlLang("fr")).toBe("fr");
  });
});

describe("strings", () => {
  const keys = Object.keys(STRINGS.en) as Key[];

  it("every language has every key, filled in", () => {
    for (const lang of LANGS) {
      expect(Object.keys(STRINGS[lang]).sort(), lang).toEqual([...keys].sort());
      for (const k of keys) expect(STRINGS[lang][k].trim().length, `${lang}.${k}`).toBeGreaterThan(0);
    }
  });

  it("the other languages keep the same placeholders as English", () => {
    const holes = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const lang of LANGS) for (const k of keys) expect(holes(STRINGS[lang][k]), `${lang}.${k}`).toEqual(holes(STRINGS.en[k]));
  });

  it("fills placeholders", () => {
    expect(tr("en", "recPlaying", { rec: "workout 0:03/1:00" })).toBe("playing: workout 0:03/1:00. synthetic data.");
    expect(tr("pt", "logNote", { n: 300 })).toContain("300");
  });
});
