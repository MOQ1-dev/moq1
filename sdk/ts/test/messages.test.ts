// Error and warning text is part of what the twin writes into its packet log, and the Python
// twin writes the same text. These tests pin the wording the two share (Python quoting of
// names, `0x` hex with two digits).

import { describe, expect, it } from "vitest";
import { deviceSpec } from "../src/registry";
import { hex0x, messageRepr, pyQuote } from "../src/runtime/bytes";
import { createCodec } from "../src/runtime/codec";
import { withChecksum } from "./helpers";

const codec = createCodec(deviceSpec("band-qc-01"));

function message(fn: () => unknown): string {
  try {
    fn();
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("did not throw");
}

describe("Python-style text", () => {
  it("quotes like repr", () => {
    expect(pyQuote("abc")).toBe("'abc'");
    expect(pyQuote("it's")).toBe('"it\'s"');
    expect(pyQuote("a\"b'c")).toBe("'a\"b\\'c'");
    expect(pyQuote("tab\there\n")).toBe("'tab\\there\\n'");
    expect(pyQuote("back\\slash")).toBe("'back\\\\slash'");
    expect(pyQuote("\u0001")).toBe("'\\x01'");
  });

  it("writes hex like format(n, '#04x')", () => {
    expect(hex0x(0)).toBe("0x00");
    expect(hex0x(9)).toBe("0x09");
    expect(hex0x(255)).toBe("0xff");
    expect(hex0x(256)).toBe("0x100");
  });

  it("writes simple values like repr", () => {
    expect(messageRepr(["a", "b"])).toBe("['a', 'b']");
    expect(messageRepr(true)).toBe("True");
    expect(messageRepr(null)).toBe("None");
    expect(messageRepr(7)).toBe("7");
  });

  it("writes floats like repr", () => {
    expect(messageRepr(72.5)).toBe("72.5");
    expect(messageRepr(0.1 + 0.2)).toBe("0.30000000000000004");
    expect(messageRepr(0.00001)).toBe("1e-05");
    expect(messageRepr(0.0001)).toBe("0.0001");
    expect(messageRepr(-0.0000001)).toBe("-1e-07");
    expect(messageRepr(1.5e-300)).toBe("1.5e-300");
    expect(messageRepr(Infinity)).toBe("inf");
    expect(messageRepr(-Infinity)).toBe("-inf");
    expect(messageRepr(NaN)).toBe("nan");
    expect(messageRepr(Number.MAX_SAFE_INTEGER)).toBe("9007199254740991");
  });

  it("writes bytes and dicts like repr", () => {
    expect(messageRepr(Uint8Array.from([128, 26, 97]))).toBe("b'\\x80\\x1aa'");
    expect(messageRepr(Uint8Array.from([34, 39]))).toBe("b'\"\\''");
    expect(messageRepr(Uint8Array.from([105, 116, 39, 115]))).toBe('b"it\'s"');
    expect(messageRepr(new Uint8Array(0))).toBe("b''");
    expect(messageRepr({ a: [1.5, null, Uint8Array.from([122])] })).toBe("{'a': [1.5, None, b'z']}");
  });

  it("escapes non-ASCII control characters and keeps printable ones", () => {
    const c = String.fromCharCode;
    expect(pyQuote(`caf${c(233)}`)).toBe(`'caf${c(233)}'`);
    expect(pyQuote(`${c(128)}${c(160)}${c(127)}`)).toBe("'\\x80\\xa0\\x7f'");
    expect(pyQuote(c(8203))).toBe("'\\u200b'"); // zero-width space: a format character
    expect(pyQuote(c(8232))).toBe("'\\u2028'"); // line separator
    expect(pyQuote(String.fromCodePoint(128512))).toBe(`'${String.fromCodePoint(128512)}'`);
    expect(pyQuote(String.fromCodePoint(917505))).toBe("'\\U000e0001'"); // a tag character
  });
});

describe("codec messages match the Python codec", () => {
  it("bad checksum and unknown command byte", () => {
    const bad = withChecksum([3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    bad[15] = 0;
    expect(message(() => codec.decode(bad, { direction: "request" }))).toBe(
      "bad checksum: got 0x00, expected 0x03",
    );
    const unknown = withChecksum([126, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(message(() => codec.decode(unknown, { direction: "request" }))).toBe(
      "unknown command byte 0x7e",
    );
  });

  it("bad magic on the big-data framing", () => {
    expect(message(() => codec.decode(Uint8Array.from([171, 0, 0, 0, 0, 0]), { framing: "big_data" }))).toBe(
      "bad magic: 0xab",
    );
  });

  it("invalid BCD names the field in single quotes", () => {
    const packet = withChecksum([1, 26, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(message(() => codec.decode(packet, { direction: "request" }))).toBe(
      "field 'year': 0x1a is not valid BCD",
    );
  });

  it("encode errors", () => {
    expect(message(() => codec.encodeResponse("battery", { level: 300 }))).toBe(
      "field 'level': 300 outside range [0, 100]",
    );
    expect(message(() => codec.encodeResponse("battery", { nope: 1 }))).toBe(
      "unknown field(s) ['nope']; layout has ['charging', 'level']",
    );
    expect(message(() => codec.encodeResponse("realtime_start", { data_type: "nope" }))).toBe(
      "field 'data_type': 'nope' is not one of ['blood_pressure', 'blood_sugar', 'ecg', 'fatigue', 'health_check', 'heart_rate', 'hrv', 'spo2', 'stress']",
    );
  });
});
