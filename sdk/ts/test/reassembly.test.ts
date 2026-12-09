// Big-data (length-prefixed) channel: messages arrive in notification-sized chunks.

import { describe, expect, it } from "vitest";
import { deviceSpec } from "../src/registry";
import { bytesToHex } from "../src/runtime/bytes";
import { createCodec } from "../src/runtime/codec";
import { checksum } from "../src/runtime/framing";
import { AssemblyError } from "../src/runtime/types";

const codec = createCodec(deviceSpec("band-qc-01"));

const night = (daysAgo: number) => ({
  days_ago: daysAgo,
  day_bytes: 12, // 4 plus 2 per stage entry
  sleep_start: 1380,
  sleep_end: 420,
  stages: [
    { stage: "light", minutes: 60 },
    { stage: "deep", minutes: 90 },
    { stage: "rem", minutes: 60 },
    { stage: "awake", minutes: 10 },
  ],
});

function sleepMessage(nights: number): Uint8Array {
  return codec.encodeResponse("sleep_history", {
    day_count: nights,
    days: Array.from({ length: nights }, (_, i) => night(i)),
  });
}

function chunks(data: Uint8Array, size: number): Uint8Array[] {
  const out: Uint8Array[] = [];
  for (let i = 0; i < data.length; i += size) out.push(data.slice(i, i + size));
  return out;
}

describe("length-prefixed framing", () => {
  it("encodes the header with the length and the CRC of the payload in the check field", () => {
    const msg = sleepMessage(1);
    const fr = codec.framing("big_data");
    expect(fr.kind).toBe("length-prefixed");
    expect(msg[2]).toBe(msg.length - 6); // length field (little-endian low byte)
    const payload = msg.slice(6);
    const crc = checksum(payload, "crc16-modbus", [0, payload.length - 1]) as number;
    expect(Array.from(msg.slice(4, 6))).toEqual([crc & 255, crc >> 8]); // little-endian
    expect(crc).not.toBe(0);
  });

  it("reassembles a message from 20-byte chunks and decodes it", () => {
    const msg = sleepMessage(3);
    expect(msg.length).toBe(6 + 1 + 3 * 14);
    const parts = chunks(msg, 20);
    expect(parts.map((p) => p.length)).toEqual([20, 20, 9]);
    const asm = codec.reassembler("big_data");
    expect(asm.feed(parts[0] as Uint8Array)).toEqual([]);
    expect(asm.pending).toBe(20);
    expect(asm.feed(parts[1] as Uint8Array)).toEqual([]);
    const done = asm.feed(parts[2] as Uint8Array);
    expect(done).toHaveLength(1);
    expect(asm.pending).toBe(0);
    expect(bytesToHex(done[0] as Uint8Array)).toBe(bytesToHex(msg));

    const d = codec.decode(done[0] as Uint8Array, { framing: "big_data" });
    expect(d.command).toBe("sleep_history");
    expect(d.fields.day_count).toBe(3);
    const days = d.fields.days as { days_ago: number; stages: { stage: string; minutes: number }[] }[];
    expect(days.map((x) => x.days_ago)).toEqual([0, 1, 2]);
    expect(days[2]?.stages.map((s) => s.stage)).toEqual(["light", "deep", "rem", "awake"]);
    expect(d.warnings).toEqual([]); // the check field is right
    expect(d.unknownFields).not.toContain("big_data.check"); // follows the spec's confidence
  });

  it("accepts a wrong check field on decode and reports a warning", () => {
    const msg = sleepMessage(1).slice();
    msg[4] = (msg[4] as number) ^ 1;
    const d = codec.decode(msg, { framing: "big_data" });
    expect(d.command).toBe("sleep_history");
    expect(d.warnings.join(" ")).toMatch(/check=0x[0-9a-f]{4} differs from crc16-modbus/);
  });

  it("works one byte at a time and picks the framing from the characteristic", () => {
    const msg = sleepMessage(2);
    const asm = codec.reassembler();
    const out: Uint8Array[] = [];
    for (const b of msg) out.push(...asm.feed([b]));
    expect(out).toHaveLength(1);
    const notify = codec.notifyCharacteristic("big_data");
    expect(notify.ref).toBe("big_data.notify");
    expect(codec.decode(out[0] as Uint8Array, { char: notify.uuid }).command).toBe("sleep_history");
  });

  it("splits two messages that arrive back to back and drops noise before the magic byte", () => {
    const a = sleepMessage(1);
    const b = sleepMessage(2);
    const stream = Uint8Array.from([1, 2, 3, ...a, ...b]);
    const out = codec.reassemble(chunks(stream, 7), "big_data");
    expect(out.map((m) => m.length)).toEqual([a.length, b.length]);
  });

  it("throws when the message is incomplete", () => {
    const msg = sleepMessage(2);
    expect(() => codec.reassemble(chunks(msg.slice(0, 30), 20), "big_data")).toThrow(AssemblyError);
    expect(() => codec.reassemble([], "big_data")).toThrow(/incomplete/);
  });

  it("drops a header that declares an absurd length and resyncs", () => {
    const good = sleepMessage(1);
    const garbage = good.slice(0, 6);
    garbage[2] = 255;
    garbage[3] = 255; // declares 65535 payload bytes
    const asm = codec.reassembler("big_data");
    const out = asm.feed(Uint8Array.from([...garbage, ...good]));
    expect(asm.dropped).toBe(1);
    expect(out).toHaveLength(1);
    expect(bytesToHex(out[0] as Uint8Array)).toBe(bytesToHex(good));
  });

  it("round-trips the SpO2 blocks (a record size of its own)", () => {
    const hours = Array.from({ length: 24 }, (_, h) => ({ min: 90 + (h % 5), max: 99 }));
    const msg = codec.encodeResponse("spo2_history", { blocks: [{ days_ago: 1, hours }] });
    expect(msg.length).toBe(6 + 49);
    const d = codec.decode(msg, { framing: "big_data" });
    const blocks = d.fields.blocks as { days_ago: number; hours: { min: number; max: number }[] }[];
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.hours).toEqual(hours);
  });

  it("decodes a request on the big-data write characteristic", () => {
    const req = codec.encodeRequest("sleep_history");
    const write = codec.writeCharacteristic("big_data");
    const d = codec.decode(req, { char: write.uuid });
    expect(d.command).toBe("sleep_history");
    expect(d.kind).toBe("request");
  });
});
