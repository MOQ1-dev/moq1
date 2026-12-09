import type { Codec, Decoded } from "@moq1/sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CMD, LIVE_ERROR, MEASURE, REPORT } from "../src/names";
import { sleepOf } from "../src/readings";
import { LOW_BATTERY_PERCENT, RequestTimeout, Session } from "../src/session";
import { chunks, firstDeviceCodec, FakeTransport, flush, respond, sleepExample } from "./helpers";

let codec: Codec;
let transport: FakeTransport;
let session: Session;
let battery = { level: 64, charging: false };

/** A band that answers the start-up commands and whatever else `extra` handles. */
function standardBand(extra: (r: Decoded) => Uint8Array[] | undefined = () => undefined) {
  return (r: Decoded): Uint8Array[] | undefined => {
    if (r.command === CMD.setTime) return [respond(codec, CMD.setTime)];
    if (r.command === CMD.battery) return [respond(codec, CMD.battery, battery)];
    return extra(r);
  };
}

function textBytes(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

beforeEach(() => {
  codec = firstDeviceCodec();
  transport = new FakeTransport(codec);
  transport.reads.set(codec.characteristicOf(CMD.firmware).uuid, textBytes("V9.9"));
  transport.reads.set(codec.characteristicOf(CMD.hardware).uuid, textBytes("H1"));
  battery = { level: 64, charging: false };
  transport.reply = standardBand();
  session = new Session(transport, codec);
});
afterEach(() => {
  session.dispose();
  vi.useRealTimers();
});

describe("start", () => {
  it("subscribes to every notify characteristic of the spec and reads the start-up values", async () => {
    await session.start();
    const expected = Object.values(codec.framings)
      .filter((f) => f.notifyRef)
      .map((f) => codec.notifyCharacteristic(f).uuid);
    expect(transport.subscribedChars.sort()).toEqual(expected.sort());
    expect(transport.writes.map((w) => w.request.command)).toEqual([CMD.setTime, CMD.battery]);
    expect(session.conditions().battery).toEqual(battery);
    expect(session.deviceTexts()).toEqual({ firmware: "V9.9", hardware: "H1" });
  });

  it("sends the clock as decimal fields the codec turns into the spec's encoding", async () => {
    await session.start();
    const set = transport.writes[0]?.request;
    expect(set?.command).toBe(CMD.setTime);
    const year = set?.fields.year as number;
    expect(year).toBe(new Date().getFullYear() - 2000);
  });

  it("keeps going when a start-up read fails and reports it as a warning", async () => {
    transport.reads.clear();
    const warnings: string[] = [];
    session.on("warning", (w) => warnings.push(w));
    await session.start();
    expect(warnings.some((w) => w.includes(CMD.firmware))).toBe(true);
    expect(session.conditions().battery?.level).toBe(64);
  });
});

/** Start the session and forget the start-up writes, so a test sees only its own traffic. */
async function started(): Promise<void> {
  await transport.connect();
  await session.start();
  transport.writes.length = 0;
}

describe("routing", () => {
  beforeEach(started);

  it("serialises requests: the second is written only after the first is answered", async () => {
    let release: (() => void) | undefined;
    transport.reply = (r) =>
      r.command === CMD.battery
        ? (new Promise<Uint8Array[]>((resolve) => {
            release = () => resolve([respond(codec, CMD.battery, battery)]);
          }) as unknown as Uint8Array[])
        : undefined;
    const first = session.request(CMD.battery);
    const second = session.request(CMD.battery);
    await flush();
    expect(transport.writes).toHaveLength(1);
    release?.();
    await first;
    await flush();
    expect(transport.writes).toHaveLength(2);
    release?.();
    expect((await second)?.command).toBe(CMD.battery);
  });

  it("times out an unanswered request and lets the next one through", async () => {
    vi.useFakeTimers();
    transport.reply = () => undefined;
    const lost = session.request(CMD.battery, {}, { timeoutMs: 500 });
    const failed = expect(lost).rejects.toBeInstanceOf(RequestTimeout);
    await vi.advanceTimersByTimeAsync(501);
    await failed;
    transport.reply = standardBand();
    const next = await session.request(CMD.battery);
    expect(next?.fields.level).toBe(64);
  });

  it("sends stream commands without waiting and delivers their answers as stream events", async () => {
    const streams: Decoded[] = [];
    session.on("stream", (d) => streams.push(d));
    transport.reply = standardBand((r) =>
      r.command === CMD.realtimeStart
        ? [respond(codec, CMD.realtimeStart, { data_type: MEASURE.heartRate, error_code: LIVE_ERROR.ok, value: 72 })]
        : undefined,
    );
    const result = await session.request(CMD.realtimeStart, { data_type: MEASURE.heartRate, action: "start" });
    expect(result).toBeUndefined();
    await flush();
    expect(streams).toHaveLength(1);
    expect(streams[0]?.fields.value).toBe(72);
  });

  it("tracks not worn from live answers and clears it when readings return", async () => {
    const seen: boolean[] = [];
    session.on("conditions", (c) => seen.push(c.notWorn));
    const live = (error: string, value: number) =>
      transport.notify(
        codec.notifyCharacteristic(codec.framingOf(CMD.realtimeStart)).uuid,
        respond(codec, CMD.realtimeStart, { data_type: MEASURE.heartRate, error_code: error, value }),
      );
    live(LIVE_ERROR.notWorn, 0);
    expect(session.conditions().notWorn).toBe(true);
    live(LIVE_ERROR.ok, 70);
    expect(session.conditions().notWorn).toBe(false);
    expect(seen).toEqual([true, false]);
  });

  it("raises low battery from unsolicited reports at the threshold and below, not above", async () => {
    expect(session.conditions().lowBattery).toBe(false); // the 64 percent start-up answer
    const notifyChar = codec.notifyCharacteristic(codec.framingOf(CMD.battery)).uuid;
    const reports: Decoded[] = [];
    session.on("report", (d) => reports.push(d));
    const report = (level: number, charging = false) =>
      transport.notify(notifyChar, respond(codec, CMD.report, { level, charging }, REPORT.battery));
    report(LOW_BATTERY_PERCENT);
    expect(session.conditions().lowBattery).toBe(true);
    report(LOW_BATTERY_PERCENT + 1, true);
    expect(session.conditions()).toMatchObject({ lowBattery: false, battery: { level: LOW_BATTERY_PERCENT + 1, charging: true } });
    report(9);
    expect(session.conditions().lowBattery).toBe(true);
    expect(reports).toHaveLength(3);
    expect(reports[0]?.kind).toBe(REPORT.battery);
  });

  it("ignores undecodable packets with a warning", async () => {
    const warnings: string[] = [];
    session.on("warning", (w) => warnings.push(w));
    const notifyChar = codec.notifyCharacteristic(codec.framingOf(CMD.battery)).uuid;
    const bad = respond(codec, CMD.battery, battery);
    bad[15] = (bad[15] ?? 0) ^ 1; // break the checksum
    transport.notify(notifyChar, bad);
    transport.notify(notifyChar, new Uint8Array([1, 2, 3]));
    expect(warnings).toHaveLength(2);
    expect(session.conditions().battery?.level).toBe(64);
  });
});

describe("multi-packet and big-data answers", () => {
  beforeEach(started);

  it("assembles a multi-packet answer", async () => {
    const name = "steps_history";
    const slot = (index: number, steps: number) =>
      respond(codec, name, { year: 26, month: 12, day: 8, slot: 4 + index, packet_index: index, packet_count: 2, steps }, "slot");
    transport.reply = standardBand((r) =>
      r.command === name ? [respond(codec, name, { packet_count: 2 }, "header"), slot(0, 48), slot(1, 20)] : undefined,
    );
    const assembled = await session.requestAssembled(name, { day_offset: 0 });
    expect(assembled.noData).toBe(false);
    expect(assembled.byKind.slot?.map((s) => s.steps)).toEqual([48, 20]);
  });

  it("returns a no-data answer as an empty assembled answer", async () => {
    const name = "steps_history";
    transport.reply = standardBand((r) => (r.command === name ? [respond(codec, name, {}, "no_data")] : undefined));
    const assembled = await session.requestAssembled(name, { day_offset: 1 });
    expect(assembled.noData).toBe(true);
  });

  it("rejects an assembled answer that arrives out of order", async () => {
    const name = "steps_history";
    const slot = (index: number) =>
      respond(codec, name, { year: 26, month: 12, day: 8, slot: 4, packet_index: index, packet_count: 2, steps: 1 }, "slot");
    transport.reply = standardBand((r) =>
      r.command === name ? [respond(codec, name, { packet_count: 2 }, "header"), slot(1), slot(0)] : undefined,
    );
    await expect(session.requestAssembled(name, { day_offset: 0 })).rejects.toThrow(/out of order/);
  });

  it("reassembles a big-data answer from 20-byte notifications and decodes the sleep nights", async () => {
    transport.reply = standardBand((r) => (r.command === CMD.sleepHistory ? chunks(sleepExample(codec)) : undefined));
    const d = await session.request(CMD.sleepHistory, { payload: 255 }, { timeoutMs: 2000 });
    expect(d).toBeDefined();
    const nights = sleepOf(d as Decoded);
    expect(nights).toEqual([
      {
        daysAgo: 0,
        startMin: 1380,
        endMin: 420,
        stages: [
          { stage: "light", minutes: 60 },
          { stage: "deep", minutes: 90 },
          { stage: "rem", minutes: 60 },
          { stage: "awake", minutes: 10 },
        ],
      },
    ]);
  });
});

describe("link changes", () => {
  beforeEach(started);

  it("fails the waiting request when the link drops", async () => {
    transport.reply = () => undefined;
    const waiting = session.request(CMD.battery, {}, { timeoutMs: 60000 });
    const failed = expect(waiting).rejects.toThrow(/link lost/);
    await flush();
    transport.drop("fault");
    await failed;
  });

  it("forgets the not-worn condition when the link drops and when it returns", async () => {
    const notWorn = () =>
      transport.notify(
        codec.notifyCharacteristic(codec.framingOf(CMD.realtimeStart)).uuid,
        respond(codec, CMD.realtimeStart, { data_type: MEASURE.heartRate, error_code: LIVE_ERROR.notWorn, value: 0 }),
      );
    notWorn();
    expect(session.conditions().notWorn).toBe(true);
    const seen: boolean[] = [];
    session.on("conditions", (c) => seen.push(c.notWorn));
    transport.drop();
    expect(session.conditions().notWorn).toBe(false);
    expect(seen).toEqual([false]);
    notWorn(); // a late packet after the drop
    transport.restore();
    expect(session.conditions().notWorn).toBe(false);
    await vi.waitFor(() => expect(transport.writes.filter((w) => w.request.command === CMD.battery)).toHaveLength(1));
  });

  it("repeats the start-up reads after the link returns, then tells listeners", async () => {
    battery = { level: 5, charging: false };
    const links: boolean[] = [];
    session.on("link", (l) => links.push(l.up));
    transport.drop();
    expect(links).toEqual([false]);
    transport.restore();
    await vi.waitFor(() => expect(links).toEqual([false, true]));
    expect(session.conditions().lowBattery).toBe(true);
    expect(transport.writes.filter((w) => w.request.command === CMD.battery)).toHaveLength(1);
  });

  it("drops half-received big-data bytes when the link drops", async () => {
    const bigChar = codec.notifyCharacteristic("big_data").uuid;
    const [first] = chunks(sleepExample());
    transport.notify(bigChar, first as Uint8Array);
    transport.drop();
    transport.restore();
    // a fresh, complete message after the drop decodes cleanly (no stale prefix is glued on)
    const packets: Decoded[] = [];
    session.on("packet", (p) => packets.push(p));
    for (const c of chunks(sleepExample())) transport.notify(bigChar, c);
    expect(packets.map((p) => p.command)).toEqual([CMD.sleepHistory]);
  });
});
