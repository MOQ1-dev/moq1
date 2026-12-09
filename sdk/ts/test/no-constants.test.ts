// The runtime must hold no protocol constants: command ids, UUIDs, offsets and magic bytes all
// come from the spec. This test reads every runtime source (recursively) and fails on
//   - hex, binary or octal literals (0x.., 0b.., 0o..),
//   - any decimal number literal that is not in the allow-list below,
//   - a string literal made of exactly two hex digits (a byte written as text),
//   - a UUID.
// Comments, string contents and regular expressions are removed before the number scan, so the
// numbers it sees are the ones that take part in the code.
// Limit: the contents of template literals (including `${...}` expressions) are removed too.

import { describe, expect, it } from "vitest";

const sources = import.meta.glob("../src/runtime/**/*.ts", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

/** Decimal numbers allowed in the runtime and what they mean in general. None of them is a
 *  protocol value. */
const ALLOWED_NUMBERS: Readonly<Record<string, string>> = {
  "0": "zero: first index, empty length, a zero byte, comparison with nothing",
  "1": "one: next index, a single byte, a single step",
  "2": "two: power-of-two base, a half, two hex digits per byte",
  "3": "byte width of the 24-bit integer type the spec schema defines (also the length of the bit prefix)",
  "4": "byte width of the 32-bit integer type the spec schema defines",
  "7": "highest bit index of one byte",
  "8": "bits per byte",
  "9": "largest decimal digit (BCD check)",
  "10": "decimal base (BCD tens digit)",
  "15": "low-nibble mask",
  "16": "hex radix when formatting or parsing hex text",
  "99": "largest value two BCD digits can hold",
  "255": "largest byte value (range check, byte mask)",
  "256": "byte radix (checksum wrap, integer to bytes)",
  "65535": "initial value (0xFFFF) of the named crc16-modbus algorithm, not a protocol value",
  "40961": "reflected polynomial (0xA001) of the named crc16-modbus algorithm, not a protocol value",
  "0.5": "half, for round-half-to-even",
  "4096": "sanity cap on a declared payload length, so garbage cannot stall the reassembler",
};

const HEX_BIN_OCT = /\b0[xXbBoO][0-9a-fA-F_]+\b/g;
const UUID = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g;
const SHORT_UUID = /\b0000[0-9a-fA-F]{4}-/g;
const HEX_BYTE_STRING = /(["'`])[0-9a-fA-F]{2}\1/g;
const DECIMAL = /(?<![\w$.])\d+(?:\.\d+)?(?![\w.])/g;

/** Source with comments, strings and regular expressions blanked out. */
function code(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\/\/[^\n]*/g, " ")
    .replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\[\s\S])*`/g, '""')
    .replace(/(?<=[=(,:!&|?]\s*)\/(?![*/])(?:[^/\\\n[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[dgimsuvy]*/g, "/re/");
}

describe("runtime sources", () => {
  const entries = Object.entries(sources);

  it("finds the runtime files", () => {
    const names = entries.map(([path]) => path.split("/").pop());
    expect(names).toEqual(
      expect.arrayContaining(["codec.ts", "fields.ts", "framing.ts", "assembler.ts", "types.ts"]),
    );
  });

  it("documents every allowed number", () => {
    for (const [n, meaning] of Object.entries(ALLOWED_NUMBERS)) {
      expect(meaning.length, n).toBeGreaterThan(5);
    }
  });

  for (const [path, text] of entries) {
    const name = path.replace("../src/runtime/", "");
    describe(name, () => {
      const stripped = code(text);

      it("has no hex, binary or octal literal", () => {
        expect(stripped.match(HEX_BIN_OCT) ?? []).toEqual([]);
      });

      it("has no decimal literal outside the allow-list", () => {
        const found = (stripped.match(DECIMAL) ?? []).filter((n) => !(n in ALLOWED_NUMBERS));
        expect([...new Set(found)]).toEqual([]);
      });

      it("has no byte written as a two-digit hex string, and no UUID", () => {
        expect(text.match(HEX_BYTE_STRING) ?? []).toEqual([]);
        expect(text.match(UUID) ?? []).toEqual([]);
        expect(text.match(SHORT_UUID) ?? []).toEqual([]);
      });
    });
  }

  it("the scanner itself catches what it should", () => {
    const bad = 'const a = 0xAB; const b = 0b101; const c = 37; const d = "7f"; // 99';
    const stripped = code(bad);
    expect(stripped.match(HEX_BIN_OCT)).toHaveLength(2);
    expect(stripped.match(DECIMAL)).toContain("37");
    expect(bad.match(HEX_BYTE_STRING)).toEqual(['"7f"']);
    expect(code("x = /[0-9]+/.test(y) // 12").match(DECIMAL)).toBeNull();
  });
});
