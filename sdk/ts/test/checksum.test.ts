import { describe, expect, it } from "vitest";
import { createDeviceCodec, deviceSpec } from "../src/registry";
import { bytesToHex, hexToBytes } from "../src/runtime/bytes";
import { createCodec } from "../src/runtime/codec";
import { checksum, LengthPrefixedFraming } from "../src/runtime/framing";
import { FramingError } from "../src/runtime/types";
import { command, field, syntheticSpec } from "./helpers";

describe("checksum", () => {
  const codec = createDeviceCodec("band-qc-01");

  it("is the algorithm and range named in the spec, written into the last byte", () => {
    const fr = createCodec(deviceSpec("band-qc-01")).framing("packet16");
    expect(fr.spec.checksum?.algorithm).toBe("sum8");
    const bytes = codec.encode("realtime_start", { data_type: "spo2", action: "start" });
    const [first, last] = fr.spec.checksum?.covers as readonly number[];
    let sum = 0;
    for (let i = first as number; i <= (last as number); i++) sum += bytes[i] as number;
    expect(bytes[fr.spec.checksum?.offset as number]).toBe(sum % 256);
  });

  it("matches a known packet", () => {
    expect(bytesToHex(codec.encode("battery"))).toBe(
      "03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 03",
    );
  });

  it("wraps around at 256", () => {
    expect(checksum([200, 100], "sum8", [0, 1])).toBe(44);
  });

  it("computes crc16-modbus (published vectors)", () => {
    const crc = (b: number[]) => checksum(b, "crc16-modbus", [0, b.length - 1]);
    expect(crc([])).toBe(0xffff);
    expect(crc([0xff])).toBe(0x00ff);
    expect(crc([0xff, 0x01])).toBe(0x8081);
    expect(crc([0x00, 0x01])).toBe(0x70c0);
  });

  it("writes the CRC little-endian into the big-data check field", () => {
    const fr = createCodec(deviceSpec("band-qc-01")).framing("big_data");
    if (!(fr instanceof LengthPrefixedFraming)) throw new Error("expected length-prefixed");
    expect(bytesToHex(fr.frame(0xbc, 0x27, [0xff]))).toBe("BC 27 01 00 FF 00 FF");
    expect(bytesToHex(fr.frame(0xbc, 0x27, []))).toBe("BC 27 00 00 FF FF");
  });

  it("is null for an algorithm the runtime does not know", () => {
    expect(checksum([1, 2], "unknown", [0, 1])).toBeNull();
  });

  it("rejects a packet with a bad checksum", () => {
    const good = hexToBytes("03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43");
    expect(codec.decode(good).fields.level).toBe(64);
    const bad = good.slice();
    bad[15] = 0x44;
    expect(() => codec.decode(bad)).toThrow(FramingError);
    expect(() => codec.decode(bad)).toThrow(/bad checksum/);
  });

  it("rejects a packet of the wrong length", () => {
    expect(() => codec.decode(new Uint8Array(15))).toThrow(/wrong length/);
    expect(() => codec.decode(new Uint8Array(17))).toThrow(FramingError);
  });

  it("does not write or verify a checksum the spec marks as unknown", () => {
    const spec = syntheticSpec([command("t", 9, [field("a", 1, "u8")], null)], [], "unknown");
    const c = createCodec(spec);
    const bytes = c.encodeRequest("t", { a: 5 });
    expect(bytes[11]).toBe(0);
    const mangled = bytes.slice();
    mangled[11] = 99;
    expect(c.decode(mangled, { direction: "request" }).command).toBe("t");
  });
});
