// The shared string files (apps/shared/strings/*.json), read straight from disk: every shipped
// language, including one added later, must match English exactly. A new file is checked with no
// change here.

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "shared", "strings");

type Strings = Record<string, unknown>;

const files = readdirSync(DIR)
  .filter((name) => name.endsWith(".json"))
  .sort()
  .map((name) => ({ name, data: JSON.parse(readFileSync(path.join(DIR, name), "utf8")) as Strings }));

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string).sort();
const textKeys = (data: Strings): string[] => Object.keys(data).filter((k) => k !== "_meta");

const english = files.find((f) => f.name === "en.json");

describe("shared strings", () => {
  it("has English, the source of truth", () => {
    expect(english).toBeDefined();
    expect(textKeys(english!.data).length).toBeGreaterThan(0);
  });

  it("every file has a complete _meta and codes, locales and orders are unique", () => {
    for (const { name, data } of files) {
      const meta = data._meta as Record<string, unknown> | undefined;
      expect(meta, `${name}: _meta`).toBeTypeOf("object");
      expect(meta?.code, `${name}: code`).toMatch(/^[a-z]{2}$/);
      expect(typeof meta?.label === "string" && meta.label.length > 0, `${name}: label`).toBe(true);
      expect(typeof meta?.locale === "string" && meta.locale.length > 0, `${name}: locale`).toBe(true);
      expect(Number.isInteger(meta?.order), `${name}: order`).toBe(true);
    }
    for (const field of ["code", "locale", "order", "label"]) {
      const values = files.map((f) => (f.data._meta as Record<string, unknown>)[field]);
      expect(new Set(values).size, `${field} values are unique`).toBe(values.length);
    }
  });

  it("English comes first in the switcher", () => {
    const orders = files.map((f) => ({ code: (f.data._meta as { code: string }).code, order: (f.data._meta as { order: number }).order }));
    orders.sort((a, b) => a.order - b.order);
    expect(orders[0]?.code).toBe("en");
  });

  for (const { name, data } of files) {
    describe(name, () => {
      const keys = textKeys(data);
      const source = textKeys(english!.data);

      it("has exactly the English keys", () => {
        expect(source.filter((k) => !keys.includes(k)), "missing").toEqual([]);
        expect(keys.filter((k) => !source.includes(k)), "extra").toEqual([]);
      });

      it("has a non-empty string for every key", () => {
        for (const key of keys) {
          expect(typeof data[key], `${name}: ${key}`).toBe("string");
          expect((data[key] as string).trim().length, `${name}: ${key}`).toBeGreaterThan(0);
        }
      });

      it("uses the same {placeholders} as English", () => {
        for (const key of source) {
          if (typeof data[key] !== "string") continue;
          expect(placeholders(data[key]), `${name}: ${key}`).toEqual(placeholders(english!.data[key] as string));
        }
      });

      it("has a .other for every .one", () => {
        for (const key of keys.filter((k) => k.endsWith(".one"))) expect(keys, `${name}: ${key}`).toContain(`${key.slice(0, -4)}.other`);
      });
    });
  }
});
