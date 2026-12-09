// Every field type the schema allows, on a made-up spec: the runtime knows no protocol.

import { describe, expect, it } from "vitest";
import { bytesToHex } from "../src/runtime/bytes";
import { createCodec } from "../src/runtime/codec";
import { CodecError } from "../src/runtime/types";
import { command, field, syntheticSpec, withChecksum } from "./helpers";

function roundTrip(fields: ReturnType<typeof field>[], values: Record<string, unknown>) {
  const codec = createCodec(syntheticSpec([command("t", 9, fields, fields)]));
  const bytes = codec.encodeResponse("t", values);
  return { codec, bytes, decoded: codec.decode(bytes).fields };
}

describe("integer types and byte order", () => {
  it("honours the framing byte order and a per-field override", () => {
    const { bytes, decoded } = roundTrip(
      [field("a", 1, "u16"), field("b", 3, "u16", { endian: "little" })],
      { a: 258, b: 258 },
    );
    expect(Array.from(bytes.slice(1, 5))).toEqual([1, 2, 2, 1]);
    expect(decoded).toEqual({ a: 258, b: 258 });
  });

  it("handles u24, u32 and signed values", () => {
    const { decoded } = roundTrip(
      [
        field("a", 1, "u24"),
        field("b", 4, "u32"),
        field("c", 8, "i16"),
        field("d", 10, "i8"),
      ],
      { a: 16777215, b: 4294967295, c: -2, d: -128 },
    );
    expect(decoded).toEqual({ a: 16777215, b: 4294967295, c: -2, d: -128 });
  });

  it("rejects a value that does not fit, a wrong type and an unknown field", () => {
    const codec = createCodec(syntheticSpec([command("t", 9, [field("a", 1, "u8")], null)]));
    expect(() => codec.encodeRequest("t", { a: 256 })).toThrow(CodecError);
    expect(() => codec.encodeRequest("t", { a: -1 })).toThrow(CodecError);
    expect(() => codec.encodeRequest("t", { a: "x" })).toThrow(CodecError);
    expect(() => codec.encodeRequest("t", { nope: 1 })).toThrow(/unknown field/);
  });

  it("checks the declared range", () => {
    const codec = createCodec(
      syntheticSpec([command("t", 9, [field("a", 1, "u8", { range: [0, 100] })], null)]),
    );
    expect(() => codec.encodeRequest("t", { a: 101 })).toThrow(/outside range/);
    expect(codec.encodeRequest("t", { a: 100 })[1]).toBe(100);
  });
});

describe("scale", () => {
  it("multiplies on decode and divides on encode, rounding half to even", () => {
    const f = [field("a", 1, "u8", { scale: 0.5 })];
    const { bytes, decoded } = roundTrip(f, { a: 10 });
    expect(bytes[1]).toBe(20);
    expect(decoded).toEqual({ a: 10 });
    const half = [field("a", 1, "u8", { scale: 1 })];
    expect(roundTrip(half, { a: 2.5 }).bytes[1]).toBe(2);
    expect(roundTrip(half, { a: 3.5 }).bytes[1]).toBe(4);
  });
});

describe("bcd, bool, enum, flags", () => {
  const fields = [
    field("d", 1, "bcd"),
    field("b", 2, "bool"),
    field("e", 3, "enum", { values: { "1": "one", "7": "seven" } }),
    field("f", 4, "flags", { bits: { "0": "low", "3": "mid" } }),
  ];

  it("round-trips names", () => {
    const { bytes, decoded } = roundTrip(fields, { d: 42, b: true, e: "seven", f: ["mid", "low"] });
    expect(Array.from(bytes.slice(1, 5))).toEqual([66, 1, 7, 9]);
    expect(decoded).toEqual({ d: 42, b: true, e: "seven", f: ["low", "mid"] });
  });

  it("shows an unlisted enum value as the number and an unnamed bit as bitN", () => {
    const codec = createCodec(syntheticSpec([command("t", 9, fields, fields)]));
    const bytes = withChecksum([9, 0, 0, 5, 16, 0, 0, 0, 0, 0, 0, 0]);
    const d = codec.decode(bytes);
    expect(d.fields.e).toBe(5);
    expect(d.fields.f).toEqual(["bit4"]);
  });

  it("rejects bad bcd digits, bcd values, unknown enum names and unknown flags", () => {
    const codec = createCodec(syntheticSpec([command("t", 9, fields, fields)]));
    expect(() => codec.decode(withChecksum([9, 0x1a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toThrow(/BCD/);
    expect(() => codec.encodeRequest("t", { d: 100 })).toThrow(CodecError);
    expect(() => codec.encodeRequest("t", { e: "nine" })).toThrow(/not one of/);
    expect(() => codec.encodeRequest("t", { f: ["nope"] })).toThrow(/unknown flag/);
  });
});

describe("text, bytes, arrays, consts", () => {
  it("pads and trims utf8, keeps raw bytes, fills consts", () => {
    const fields = [
      field("t", 1, "utf8", { length: 4 }),
      field("r", 5, "bytes", { length: 2 }),
      field("k", 7, "u8", { const: 77 }),
    ];
    const { bytes, decoded } = roundTrip(fields, { t: "ab", r: Uint8Array.from([1, 2]) });
    expect(bytesToHex(bytes.slice(1, 8))).toBe("61 62 00 00 01 02 4D");
    expect(decoded.t).toBe("ab");
    expect(bytesToHex(decoded.r as Uint8Array)).toBe("01 02");
    expect(decoded.k).toBe(77);
    const codec = createCodec(syntheticSpec([command("t", 9, fields, fields)]));
    expect(() => codec.encodeRequest("t", { t: "toolong" })).toThrow(/exceed length/);
  });

  it("warns when a const differs and still accepts the packet", () => {
    const fields = [field("k", 1, "u8", { const: 7 })];
    const codec = createCodec(syntheticSpec([command("t", 9, fields, fields)]));
    const d = codec.decode(withChecksum([9, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
    expect(d.fields.k).toBe(8);
    expect(d.warnings).toHaveLength(1);
  });

  it("encodes and decodes arrays with a fixed count or a count field", () => {
    const fields = [
      field("n", 1, "u8"),
      field("xs", 2, "array", { item: "u16", count_from: "n" }),
      field("ys", 8, "array", { item: "u8", count: 2 }),
    ];
    const { bytes, decoded } = roundTrip(fields, { xs: [1, 2, 3], ys: [9, 8] });
    expect(bytes[1]).toBe(3); // count filled from the data
    expect(decoded).toEqual({ n: 3, xs: [1, 2, 3], ys: [9, 8] });
    const codec = createCodec(syntheticSpec([command("t", 9, fields, fields)]));
    expect(() => codec.encodeRequest("t", { ys: [1] })).toThrow(/needs 2 items/);
  });
});

describe("records", () => {
  it("handles a fixed record size and a count field", () => {
    const fields = [
      field("n", 1, "u8"),
      field("rows", 2, "records", {
        count_from: "n",
        record_size: 2,
        fields: [field("a", 0, "u8"), field("b", 1, "u8")],
      }),
    ];
    const { decoded } = roundTrip(fields, { rows: [{ a: 1, b: 2 }, { a: 3, b: 4 }] });
    expect(decoded).toEqual({
      n: 2,
      rows: [
        { a: 1, b: 2 },
        { a: 3, b: 4 },
      ],
    });
  });

  it("handles a size taken from a field of the record, with an adjustment", () => {
    const fields = [
      field("rows", 1, "records", {
        count: 2,
        record_size_from: "len",
        record_size_adjust: 1,
        fields: [field("len", 0, "u8"), field("x", 1, "u8")],
      }),
    ];
    const codec = createCodec(syntheticSpec([command("t", 9, fields, fields)]));
    // record 1: len 1 -> size 2, record 2 starts at 3
    const d = codec.decode(withChecksum([9, 1, 7, 1, 8, 0, 0, 0, 0, 0, 0, 0]));
    expect(d.fields.rows).toEqual([
      { len: 1, x: 7 },
      { len: 1, x: 8 },
    ]);
  });

  it("handles a nested group sized by the enclosing record (length_from and length_adjust)", () => {
    const fields = [
      field("rows", 1, "records", {
        count: 1,
        record_size_from: "len",
        record_size_adjust: 1,
        fields: [
          field("len", 0, "u8"),
          field("steps", 1, "records", {
            length_from: "len",
            length_adjust: 0,
            record_size: 2,
            fields: [field("p", 0, "u8"), field("q", 1, "u8")],
          }),
        ],
      }),
    ];
    const codec = createCodec(syntheticSpec([command("t", 9, fields, fields)]));
    const d = codec.decode(withChecksum([9, 4, 1, 2, 3, 4, 0, 0, 0, 0, 0, 0]));
    expect(d.fields.rows).toEqual([
      {
        len: 4,
        steps: [
          { p: 1, q: 2 },
          { p: 3, q: 4 },
        ],
      },
    ]);
  });
});

describe("text with a run to the end of the data", () => {
  it("reads a utf8 field without a length up to the end of the payload", () => {
    const fields = [field("t", 1, "utf8")];
    const codec = createCodec(syntheticSpec([command("t", 9, fields, fields)]));
    const d = codec.decode(withChecksum([9, 104, 105, 0, 0, 0, 0, 0, 0, 0, 0, 0]));
    expect(d.fields.t).toBe("hi");
  });
});
