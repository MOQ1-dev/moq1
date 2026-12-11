// A device may set the spec's error flag on the command byte of an answer. `decode` does not read
// such a packet (it throws UnknownCommand); `errorAnswer` recognises it without throwing.

import { describe, expect, it } from "vitest";
import { deviceSpec } from "../src/registry";
import { createCodec } from "../src/runtime/codec";
import { FixedFraming } from "../src/runtime/framing";
import { UnknownCommand } from "../src/runtime/types";
import { command, field, syntheticSpec } from "./helpers";

const codec = createCodec(deviceSpec("band-qc-01"));
const framing = codec.framing(codec.defaultFraming) as FixedFraming;

function flagged(name: string): Uint8Array {
  // a command with no answer packet in the spec (keep-alive) is built from its request
  const cmd = codec.command(name);
  const base = cmd.response?.none ? codec.encodeRequest(name) : codec.encodeResponse(name);
  const bytes = Array.from(base);
  bytes[framing.commandOffset] = (bytes[framing.commandOffset] as number) | framing.errorFlagMask;
  return framing.seal(bytes);
}

describe("errorAnswer", () => {
  it("takes the mask from the spec", () => {
    expect(framing.errorFlagMask).toBe(
      (deviceSpec("band-qc-01").framings[codec.defaultFraming] as { error_flag: { mask: number } }).error_flag.mask,
    );
    expect(framing.errorFlagMask).toBeGreaterThan(0);
  });

  it("names the command whose answer carries the flag", () => {
    const packet = flagged("realtime_start");
    expect(() => codec.decode(packet)).toThrow(UnknownCommand);
    const found = codec.errorAnswer(packet);
    expect(found?.command).toBe("realtime_start");
    expect(found?.id).toBe(codec.command("realtime_start").id);
    const keepalive = codec.errorAnswer(flagged("realtime_keepalive"));
    expect(keepalive?.command).toBe("realtime_keepalive");
  });

  it("works from a characteristic too", () => {
    const char = codec.notifyCharacteristic(framing).uuid;
    expect(codec.errorAnswer(flagged("battery"), { char })?.command).toBe("battery");
  });

  it("is null for a normal answer, a bad checksum, a wrong length and garbage", () => {
    expect(codec.errorAnswer(codec.encodeResponse("realtime_start"))).toBeNull();
    const bad = flagged("realtime_start");
    bad[bad.length - 1] = ((bad[bad.length - 1] as number) + 1) % 256;
    expect(codec.errorAnswer(bad)).toBeNull();
    expect(codec.errorAnswer(new Uint8Array(3))).toBeNull();
    expect(codec.errorAnswer(new Uint8Array(0))).toBeNull();
    expect(codec.errorAnswer(new Uint8Array(framing.length).fill(255))).toBeNull();
  });

  it("gives no command name when the cleared id belongs to none", () => {
    const known = new Set(codec.spec.commands.map((c) => c.id));
    let unused = 1;
    while (known.has(unused) || known.has(unused | framing.errorFlagMask)) unused++;
    const bytes = new Array<number>(framing.length).fill(0);
    bytes[framing.commandOffset] = unused | framing.errorFlagMask;
    const found = codec.errorAnswer(framing.seal(bytes));
    expect(found).toEqual(expect.objectContaining({ id: unused, command: undefined }));
  });

  it("is null when the spec names no error flag", () => {
    const plain = createCodec(
      syntheticSpec([command("ping", 5, [], [field("v", 1, "u8")])]),
    );
    const fr = plain.framing("main") as FixedFraming;
    expect(fr.errorFlagMask).toBe(0);
    const bytes = new Array<number>(12).fill(0);
    bytes[0] = 5 | 0x80;
    expect(plain.errorAnswer(fr.seal(bytes))).toBeNull();
  });
});
