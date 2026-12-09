import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { LANGS, MISSING_MARK, t } from "../src/i18n.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, "../strings");

function load(lang: string): Record<string, string> {
  return JSON.parse(readFileSync(path.join(dir, `${lang}.json`), "utf8"));
}

describe("strings", () => {
  it("has one file per language and nothing else", () => {
    expect(readdirSync(dir).sort()).toEqual(LANGS.map((l) => `${l}.json`).sort());
  });

  const en = load("en");

  for (const lang of LANGS) {
    it(`${lang} has the same keys as en`, () => {
      expect(Object.keys(load(lang)).sort()).toEqual(Object.keys(en).sort());
    });

    it(`${lang} keeps every placeholder of en`, () => {
      const table = load(lang);
      const names = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
      for (const [key, value] of Object.entries(en)) {
        expect(names(table[key] ?? ""), key).toEqual(names(value));
      }
    });

    it(`${lang} is lowercase prose (capitals only in acronyms)`, () => {
      for (const [key, value] of Object.entries(load(lang))) {
        const withoutAcronyms = value.replace(/\b[A-Z]{2,}\b/g, "").replace(/\{\w+\}/g, "");
        expect(withoutAcronyms, key).toBe(withoutAcronyms.toLocaleLowerCase(lang));
        expect(value.trim(), key).not.toBe("");
      }
    });
  }

  it("marks a missing key instead of hiding it", () => {
    expect(t("en", "no.such.key")).toBe(`${MISSING_MARK}no.such.key]`);
  });

  it("fills placeholders", () => {
    expect(t("en", "steps-ring.goal", { goal: "10,000" })).toBe("goal 10,000");
  });
});
