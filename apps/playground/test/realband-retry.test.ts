// The real-band client tolerates one error-flagged answer to the first live start: it sends the start
// again once, 2 s later. Scripted link, fake timers, packets built from the spec.

import { FixedFraming, createCodec, deviceSpec, type Codec } from "@moq1/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RealBandClient, CMD, applyPacket, emptyValues, liveOverlay } from "../src/realband/client.ts";
import type { Link } from "../src/realband/link.ts";
import { REAL_TABLES } from "../src/realband/i18n.ts";

const codec: Codec = createCodec(deviceSpec("band-qc-01"));

function errorAnswerTo(command: string, c: Codec = codec): Uint8Array {
  const framing = c.framingOf(command);
  if (!(framing instanceof FixedFraming)) throw new Error("fixed framing expected");
  const base = c.command(command).response?.none ? c.encodeRequest(command) : c.encodeResponse(command);
  const bytes = Array.from(base);
  bytes[framing.commandOffset] = (bytes[framing.commandOffset] as number) | framing.errorFlagMask;
  return framing.seal(bytes);
}

class ScriptedLink implements Link {
  readonly name = undefined;
  written: string[] = [];
  private notify: (c: string, b: Uint8Array) => void = () => undefined;
  constructor(private readonly c: Codec = codec) {}
  async write(char: string, bytes: Uint8Array): Promise<void> {
    const d = this.c.decode(bytes, { char });
    this.written.push(d.command);
    // the band answers the start-up commands, never the start (it streams)
    const answer = this.answer(d.command);
    if (answer) queueMicrotask(() => this.notify(this.c.notifyCharacteristic(this.c.framingOf(CMD.realtimeStart)).uuid, answer));
  }
  private answer(command: string): Uint8Array | undefined {
    if (command === CMD.setTime) return this.c.encodeResponse(CMD.setTime);
    if (command === CMD.battery) return this.c.encodeResponse(CMD.battery, { level: 70, charging: false });
    return undefined;
  }
  async read(): Promise<Uint8Array> {
    return new TextEncoder().encode("X1");
  }
  async subscribe(): Promise<void> {}
  onNotify(fn: (c: string, b: Uint8Array) => void): void {
    this.notify = fn;
  }
  onDown(): void {}
  async reopen(): Promise<void> {}
  close(): void {}
  emit(bytes: Uint8Array): void {
    this.notify(this.c.notifyCharacteristic(this.c.framingOf(CMD.realtimeStart)).uuid, bytes);
  }
  starts(): number {
    return this.written.filter((c) => c === CMD.realtimeStart).length;
  }
}

let link: ScriptedLink;
let client: RealBandClient;

beforeEach(async () => {
  vi.useFakeTimers();
  link = new ScriptedLink();
  client = new RealBandClient(link, codec, { answerMs: 500, keepaliveMs: 600_000 });
  const started = client.start();
  await vi.advanceTimersByTimeAsync(10);
  await started;
});
afterEach(async () => {
  await client.stop();
  vi.useRealTimers();
});

describe("an error answer to the first start", () => {
  it("is a note, never an exception", () => {
    const notes: string[] = [];
    client.on((ev) => {
      if (ev.type === "note") notes.push(ev.text);
    });
    expect(() => link.emit(errorAnswerTo(CMD.realtimeStart))).not.toThrow();
    expect(notes.some((n) => n.includes("error answer"))).toBe(true);
  });

  it("sends the start again once, 2 s later, and never twice", async () => {
    expect(link.starts()).toBe(1);
    link.emit(errorAnswerTo(CMD.realtimeStart));
    await vi.advanceTimersByTimeAsync(1999);
    expect(link.starts()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(link.starts()).toBe(2);
    link.emit(errorAnswerTo(CMD.realtimeStart));
    await vi.advanceTimersByTimeAsync(20_000);
    expect(link.starts()).toBe(2);
  });

  it("is ignored for other commands and after the first seconds", async () => {
    link.emit(errorAnswerTo(CMD.battery));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(link.starts()).toBe(1);
    link.emit(errorAnswerTo(CMD.realtimeStart));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(link.starts()).toBe(1);
  });
});

describe("a normal start", () => {
  it("is not repeated", async () => {
    link.emit(codec.encodeResponse(CMD.realtimeStart, { data_type: "heart_rate", error_code: "ok", value: 0 }));
    await vi.advanceTimersByTimeAsync(30_000);
    expect(link.starts()).toBe(1);
  });
});

// What the studio preview is given while it follows a real device: the overlay of the client's values.
// The first reading of a real unit comes about 26 s after the start, a ring may answer the first start
// with an error flag and be started again, and the warm-up answers carry 0 (see the spec's notes on
// realtime_start). Every one of those steps has to reach the preview, and the reading after them.
describe.each(["band-qc-01", "ring-qc-01"] as const)("the studio preview's heart rate, %s spec", (deviceId) => {
  const c = createCodec(deviceSpec(deviceId));

  afterEach(async () => {
    vi.useRealTimers();
  });

  it("gets every value after an error answer, the retry, the warm-up zeros and the first reading", async () => {
    vi.useFakeTimers();
    const ring = new ScriptedLink(c);
    const own = new RealBandClient(ring, c, { answerMs: 500, keepaliveMs: 600_000 });
    const overlays: ReturnType<typeof liveOverlay>[] = [];
    own.on((ev) => {
      if (ev.type === "values") overlays.push(liveOverlay(ev.values));
    });
    const started = own.start();
    await vi.advanceTimersByTimeAsync(10);
    await started;
    const answer = (value: number, error_code = "ok") => c.encodeResponse(CMD.realtimeStart, { data_type: "heart_rate", error_code, value });
    // the first start gets an error answer; the start is sent again 2 s later
    ring.emit(errorAnswerTo(CMD.realtimeStart, c));
    await vi.advanceTimersByTimeAsync(2000);
    expect(ring.written.filter((w) => w === CMD.realtimeStart)).toHaveLength(2);
    // warm-up: not worn once, then 0 with value 0, then the reading about 26 s later
    ring.emit(answer(0, "not_worn"));
    expect(own.current()).toMatchObject({ worn: false, heart_rate: 0 });
    ring.emit(answer(0));
    await vi.advanceTimersByTimeAsync(26_000);
    expect(liveOverlay(own.current())).toMatchObject({ link_up: true, worn: true, heart_rate: 0 });
    ring.emit(answer(59));
    expect(liveOverlay(own.current())).toMatchObject({ link_up: true, worn: true, heart_rate: 59 });
    // and every later reading, up and down
    for (const bpm of [61, 58, 120]) {
      ring.emit(answer(bpm));
      expect(overlays.at(-1)).toMatchObject({ link_up: true, worn: true, heart_rate: bpm });
    }
    await own.stop();
  });

  it("a reading is in the overlay with the worn flag set, so the preview shows it whatever the twin's own state says", () => {
    const next = applyPacket(emptyValues(), c.decode(c.encodeResponse(CMD.realtimeStart, { data_type: "heart_rate", error_code: "ok", value: 59 })));
    expect(liveOverlay({ ...next, link_up: true })).toMatchObject({ link_up: true, worn: true, heart_rate: 59 });
  });
});

describe("measuring", () => {
  it("is the word the panel shows until the first value above 0, in four languages", () => {
    expect(REAL_TABLES.en.measuring).toBe("measuring, about 30 s");
    expect(REAL_TABLES.pt.measuring).toBe("medindo, cerca de 30 s");
    expect(REAL_TABLES.es.measuring).toBe("midiendo, unos 30 s");
    expect(REAL_TABLES.fr.measuring).toBe("mesure en cours, environ 30 s");
  });

  it("the warm-up answers keep the value at 0 and the first real one sets it", () => {
    const answer = (value: number) =>
      codec.decode(codec.encodeResponse(CMD.realtimeStart, { data_type: "heart_rate", error_code: "ok", value }));
    let v = applyPacket(emptyValues(), answer(0));
    expect(v.heart_rate).toBe(0);
    v = applyPacket(v, answer(71));
    expect(v.heart_rate).toBe(71);
  });
});
