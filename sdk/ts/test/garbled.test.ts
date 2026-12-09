// Unknown and garbled packets: the runtime must fail with its own error types, never with a
// stray exception, and never loop or read past the data.

import { describe, expect, it } from "vitest";
import { deviceSpec } from "../src/registry";
import { createCodec } from "../src/runtime/codec";
import { CodecError, FramingError, UnknownCommand } from "../src/runtime/types";
import { rng, withChecksum } from "./helpers";

const spec = deviceSpec("band-qc-01");
const codec = createCodec(spec);

describe("unknown and malformed packets", () => {
  it("names an unknown command byte", () => {
    const known = new Set(spec.commands.map((c) => c.id));
    let unused = 1;
    while (known.has(unused) || spec.notifications.some((n) => n.id === unused)) unused++;
    const packet = withChecksum([unused, ...new Array<number>(14).fill(0), 0]);
    expect(() => codec.decode(packet)).toThrow(UnknownCommand);
    expect(() => codec.decode(packet)).toThrow(/unknown command byte/);
  });

  it("rejects empty and truncated input", () => {
    expect(() => codec.decode(new Uint8Array(0))).toThrow(FramingError);
    expect(() => codec.decode(new Uint8Array(3))).toThrow(FramingError);
    expect(() => codec.decode(new Uint8Array(0), { framing: "big_data" })).toThrow(FramingError);
  });

  it("rejects a length-prefixed message with a wrong magic or a wrong length", () => {
    const good = codec.encodeResponse("sleep_history", { day_count: 0 });
    expect(() => codec.decode(good, { framing: "big_data" })).not.toThrow();
    const wrongMagic = good.slice();
    wrongMagic[0] = 1;
    expect(() => codec.decode(wrongMagic, { framing: "big_data" })).toThrow(/bad magic/);
    expect(() => codec.decode(good.slice(0, good.length - 1), { framing: "big_data" })).toThrow(
      /wrong length/,
    );
  });

  it("rejects a record that runs past the end of the data", () => {
    const good = codec.encodeResponse("sleep_history", {
      day_count: 1,
      days: [{ days_ago: 0, day_bytes: 4, sleep_start: 1, sleep_end: 2 }],
    });
    // claim one more night than the payload holds
    const lying = good.slice();
    lying[6] = 2;
    expect(() => codec.decode(lying, { framing: "big_data" })).toThrow(CodecError);
  });

  it("reports an unknown enum byte as the number, not an error", () => {
    const packet = codec.encodeResponse("realtime_start", { data_type: 99 });
    const d = codec.decode(packet);
    expect(d.command).toBe("realtime_start");
    expect(d.fields.data_type).toBe(99);
  });

  it("refuses to encode an unknown command or a request-less answer", () => {
    expect(() => codec.encodeRequest("no_such_command")).toThrow(/no command or notification/);
    expect(() => codec.encodeResponse("blink")).toThrow(/no answer packet/);
  });

  it("fails with a codec error for an unknown characteristic or framing", () => {
    expect(() => codec.characteristic("nope.write")).toThrow(CodecError);
    expect(() => codec.decode(new Uint8Array(16), { framing: "nope" })).toThrow(CodecError);
  });
});

describe("fuzz: random packets never escape with a foreign error", () => {
  const random = rng(7);
  const fixedIds = [...spec.commands, ...spec.notifications]
    .filter((c) => (c.framing ?? spec.default_framing) === spec.default_framing && c.id !== undefined)
    .map((c) => c.id as number);

  function attempt(bytes: Uint8Array, opts: Parameters<typeof codec.decode>[1]) {
    try {
      codec.decode(bytes, opts);
    } catch (e) {
      expect(e).toBeInstanceOf(CodecError);
    }
  }

  it("16-byte packets with a valid checksum, both directions", () => {
    for (let n = 0; n < 1500; n++) {
      const body = Array.from({ length: 15 }, () => Math.floor(random() * 256));
      if (n % 2 === 0) body[0] = fixedIds[Math.floor(random() * fixedIds.length)] as number;
      const packet = withChecksum([...body, 0]);
      attempt(packet, { direction: "response" });
      attempt(packet, { direction: "request" });
    }
  });

  it("big-data messages with a consistent header and random payload", () => {
    const fr = codec.framing("big_data");
    for (let n = 0; n < 400; n++) {
      const len = Math.floor(random() * 90);
      const payload = Array.from({ length: len }, () => Math.floor(random() * 256));
      const sub = n % 2 === 0 ? spec.commands.find((c) => c.name === "sleep_history") : spec.commands.find((c) => c.name === "spo2_history");
      const message = Uint8Array.from([
        fr.spec.magic as number,
        sub?.subcommand?.value as number,
        len & 255,
        len >> 8,
        0,
        0,
        ...payload,
      ]);
      attempt(message, { framing: "big_data", direction: "response" });
      attempt(message, { framing: "big_data", direction: "request" });
    }
  });

  it("the reassembler survives random chunks", () => {
    const asm = codec.reassembler("big_data");
    for (let n = 0; n < 300; n++) {
      const chunk = Array.from({ length: Math.floor(random() * 25) }, () => Math.floor(random() * 256));
      asm.feed(chunk);
      expect(asm.pending).toBeLessThan(asm.maxPayload + 10);
    }
  });
});
