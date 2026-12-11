import type { Codec, Decoded } from "@moq1/sdk";
import { FixedFraming } from "@moq1/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { heartRateText } from "../src/format";
import { LiveHub } from "../src/live";
import { CMD, MEASURE } from "../src/names";
import { Session } from "../src/session";
import { FakeTransport, firstDeviceCodec, flush, respond } from "./helpers";

let codec: Codec;
let transport: FakeTransport;
let session: Session;
let hub: LiveHub;

/** An answer to `command` with the spec's error flag set on its command byte, sealed with a
 *  valid checksum, built from the spec (no bytes written here). */
function errorAnswerTo(command: string): Uint8Array {
  const framing = codec.framingOf(command);
  if (!(framing instanceof FixedFraming)) throw new Error("fixed framing expected");
  // a command with no answer packet in the spec (keep-alive) is built from its request
  const none = codec.command(command).response?.none;
  const bytes = Array.from(none ? codec.encodeRequest(command) : codec.encodeResponse(command));
  bytes[framing.commandOffset] = (bytes[framing.commandOffset] as number) | framing.errorFlagMask;
  return framing.seal(bytes);
}

const starts = () => transport.writes.filter((w) => w.request.command === CMD.realtimeStart).length;
const notifyChar = () => codec.notifyCharacteristic(codec.framingOf(CMD.realtimeStart)).uuid;

beforeEach(async () => {
  vi.useFakeTimers();
  codec = firstDeviceCodec();
  transport = new FakeTransport(codec);
  transport.reads.set(codec.characteristicOf(CMD.firmware).uuid, new TextEncoder().encode("V1"));
  transport.reads.set(codec.characteristicOf(CMD.hardware).uuid, new TextEncoder().encode("H1"));
  transport.reply = (r: Decoded) => {
    if (r.command === CMD.setTime) return [respond(codec, CMD.setTime)];
    if (r.command === CMD.battery) return [respond(codec, CMD.battery, { level: 80, charging: false })];
    return undefined;
  };
  session = new Session(transport, codec);
  await session.start();
  hub = new LiveHub(session, { keepaliveMs: 600_000 });
});
afterEach(() => {
  hub.dispose();
  session.dispose();
  vi.useRealTimers();
});

describe("an error answer to the first start", () => {
  it("is not decoded and does not throw", () => {
    const warnings: string[] = [];
    session.on("warning", (w) => warnings.push(w));
    expect(() => transport.notify(notifyChar(), errorAnswerTo(CMD.realtimeStart))).not.toThrow();
    expect(warnings.some((w) => w.includes("error answer"))).toBe(true);
  });

  it("sends the start again once, 2 s later", async () => {
    await hub.acquire(MEASURE.heartRate, "t");
    expect(starts()).toBe(1);
    transport.notify(notifyChar(), errorAnswerTo(CMD.realtimeStart));
    await vi.advanceTimersByTimeAsync(1999);
    expect(starts()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await flush();
    expect(starts()).toBe(2);
    expect(transport.writes.at(-1)?.request.fields).toEqual(transport.writes.find((w) => w.request.command === CMD.realtimeStart)?.request.fields);
  });

  it("never repeats more than once: a second error answer is left alone", async () => {
    await hub.acquire(MEASURE.heartRate, "t");
    transport.notify(notifyChar(), errorAnswerTo(CMD.realtimeStart));
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    expect(starts()).toBe(2);
    transport.notify(notifyChar(), errorAnswerTo(CMD.realtimeStart));
    transport.notify(notifyChar(), errorAnswerTo(CMD.realtimeKeepalive));
    await vi.advanceTimersByTimeAsync(20_000);
    await flush();
    expect(starts()).toBe(2);
  });

  it("also counts when the error flag is on a keep-alive answer", async () => {
    await hub.acquire(MEASURE.heartRate, "t");
    transport.notify(notifyChar(), errorAnswerTo(CMD.realtimeKeepalive));
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    expect(starts()).toBe(2);
  });

  it("is ignored for other commands, after the first seconds and once the measurement is stopped", async () => {
    await hub.acquire(MEASURE.heartRate, "t");
    transport.notify(notifyChar(), errorAnswerTo(CMD.battery));
    await vi.advanceTimersByTimeAsync(10_000);
    await flush();
    expect(starts()).toBe(1);

    await vi.advanceTimersByTimeAsync(5_000); // now well past the first seconds
    transport.notify(notifyChar(), errorAnswerTo(CMD.realtimeStart));
    await vi.advanceTimersByTimeAsync(5_000);
    await flush();
    expect(starts()).toBe(1);

    await hub.release("t");
    await hub.acquire(MEASURE.heartRate, "t");
    expect(starts()).toBe(2);
    transport.notify(notifyChar(), errorAnswerTo(CMD.realtimeStart));
    await hub.release("t");
    await vi.advanceTimersByTimeAsync(5_000);
    await flush();
    expect(starts()).toBe(2);
  });
});

describe("a normal start", () => {
  it("is not repeated", async () => {
    await hub.acquire(MEASURE.heartRate, "t");
    transport.notify(
      notifyChar(),
      respond(codec, CMD.realtimeStart, { data_type: "heart_rate", error_code: "ok", value: 0 }),
    );
    await vi.advanceTimersByTimeAsync(30_000);
    await flush();
    expect(starts()).toBe(1);
  });
});

describe("the live heart-rate number", () => {
  it("says it is measuring while no value above 0 has come", () => {
    expect(heartRateText(null, true)).toBe("measuring, about 30 s");
    expect(heartRateText(0, true)).toBe("measuring, about 30 s");
  });
  it("shows the first value above 0", () => {
    expect(heartRateText(72, true)).toBe("72");
  });
  it("shows a dash when nothing is measuring", () => {
    expect(heartRateText(null, false)).toBe("--");
  });
});
