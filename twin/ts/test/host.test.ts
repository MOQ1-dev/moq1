// The host: construction, listeners, the timer loop and its error trace, recording validation.
// What the twin answers is proven against the Python twin in parity.test.ts; this file covers the
// parts of the host that are TypeScript's own (a timer instead of asyncio, text instead of files).

import { afterEach, describe, expect, it, vi } from "vitest";
import { DEVICE_IDS, createDeviceCodec } from "@moq1/sdk";
import {
  HostError,
  RecordingError,
  createTwinHost,
  hostNaiveNow,
  isoMs,
  naiveMs,
  parseRecording,
  type HostEvent,
  type Outgoing,
  type TwinHost,
} from "../src/index";

const SNAPSHOT_KEYS = [
  "type",
  "device",
  "simulated",
  "link_up",
  "heart_rate",
  "hrv",
  "spo2",
  "steps",
  "calories",
  "distance",
  "battery",
  "charging",
  "worn",
  "sleep_stage",
  "live",
  "faults",
  "locked",
  "recording",
  "recordings",
  "firmware",
  "hardware",
];

const HEADER = '{"type":"header","device":"d","synthetic":true,"session":"s","interval_s":5,"seed":1}';
const sample = (t: number, stage: string | null = null): string =>
  JSON.stringify({ t, heart_rate: 70, hrv: 40, spo2: 97, steps: 0, calories: 0, distance: 0, worn: true, sleep_stage: stage });

/** A host on a clock the test moves by hand. */
function rig(device = "band-qc-01", recordings?: Record<string, string>): { host: TwinHost; at: (s: number) => void } {
  let t = 0;
  const base = naiveMs(2026, 3, 14, 10, 37, 21);
  const host = createTwinHost(device, { hostNow: () => base + Math.round(t * 1000), monotonic: () => t, recordings });
  return { host, at: (s) => void (t = s) };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("parseRecording", () => {
  const keys = "['device', 'interval_s', 'seed', 'session', 'synthetic', 'type']";

  it("reads a recording and its duration", () => {
    const r = parseRecording([HEADER, sample(0), "", sample(1, "rem")].join("\n"), "x.jsonl");
    expect(r.samples).toHaveLength(2);
    expect(r.duration).toBe(1);
    expect(parseRecording(`${HEADER.replace("}", ',"simulated":true}')}\n${sample(0)}`).duration).toBe(0);
  });

  it("says what is wrong in the Python twin's words", () => {
    const text = (...lines: string[]): string => lines.join("\n");
    const message = (s: string): string => {
      try {
        parseRecording(s, "x.jsonl");
      } catch (e) {
        expect(e).toBeInstanceOf(RecordingError);
        return (e as Error).message;
      }
      throw new Error("did not throw");
    };
    expect(message("  \n \n")).toBe("x.jsonl: empty");
    expect(message('{"t":0}')).toBe(`x.jsonl: line 1 must be a header with keys ${keys} (and optionally ['simulated'])`);
    expect(message(text(HEADER.replace("}", ',"x":1}'), sample(0)))).toContain("line 1 must be a header");
    expect(message(text(HEADER, '{"t":0}'))).toBe(
      "x.jsonl:2: sample keys must be ['calories', 'distance', 'heart_rate', 'hrv', 'sleep_stage', 'spo2', 'steps', 't', 'worn']",
    );
    expect(message(text(HEADER, sample(0, "nap")))).toBe("x.jsonl:2: bad sleep_stage 'nap'");
    expect(message(text(HEADER, sample(5), sample(3)))).toBe("x.jsonl:3: t goes backwards");
    expect(message('{"a":')).toContain("x.jsonl: invalid JSON: ");
  });

  it("splits lines where Python's splitlines does", () => {
    const r = parseRecording([HEADER, sample(0), sample(1)].join("\r\n"));
    expect(r.samples).toHaveLength(2);
    const old = parseRecording([HEADER, sample(0), sample(2)].join("\r"));
    expect(old.samples).toHaveLength(2);
  });
});

describe("createTwinHost", () => {
  for (const device of DEVICE_IDS) {
    it(`builds a host for ${device}`, () => {
      const { host } = rig(device, { b: "x", a: "y" });
      expect(host.deviceId).toBe(device);
      expect(Object.keys(host.snapshot())).toEqual(SNAPSHOT_KEYS);
      expect(host.snapshot().recordings).toEqual(["a", "b"]);
      expect(host.snapshot().simulated).toBe(true);
      expect(host.uartWriteUuid()).toBe(host.twin.codec.characteristic("uart.write").uuid);
      expect(host.recordings()).toEqual(["a", "b"]);
    });
  }

  it("refuses a device the SDK does not know", () => {
    expect(() => createTwinHost("nope-01")).toThrow(/no device/);
  });

  it("runs on the real clock with no options", () => {
    const host = createTwinHost("band-qc-01");
    const before = Date.now();
    host.write(host.uartWriteUuid(), createDeviceCodec("band-qc-01").encode("battery"));
    const stamp = host.twin.log.records[0]?.ts as string;
    expect(stamp.slice(0, 10)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const local = isoMs(before - new Date(before).getTimezoneOffset() * 60_000);
    expect(Math.abs(Date.parse(`${stamp}Z`) - Date.parse(`${local}Z`))).toBeLessThan(120_000);
    expect(host.snapshot().link_up).toBe(true);
  });

  it("reads the machine's wall clock as naive time in any time zone", () => {
    const saved = process.env.TZ;
    try {
      for (const zone of ["UTC", "America/New_York", "Asia/Kolkata", "Pacific/Auckland"]) {
        process.env.TZ = zone;
        const wall = new Intl.DateTimeFormat("sv-SE", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date());
        const naive = isoMs(hostNaiveNow()).slice(0, 16).replace("T", " ");
        // the two reads can straddle a minute change; either side is the same wall clock
        const delta = Math.abs(Date.parse(`${wall.replace(" ", "T")}:00Z`) - Date.parse(`${naive.replace(" ", "T")}:00Z`));
        expect(delta, zone).toBeLessThanOrEqual(60_000);
      }
    } finally {
      if (saved === undefined) delete process.env.TZ;
      else process.env.TZ = saved;
    }
  });

  it("starts with a different history for a different seed", () => {
    const a = createTwinHost("band-qc-01", { seed: 0, hostNow: () => naiveMs(2026, 3, 14, 12) });
    const b = createTwinHost("band-qc-01", { seed: 1, hostNow: () => naiveMs(2026, 3, 14, 12) });
    expect(a.snapshot().steps).not.toBe(b.snapshot().steps);
  });
});

describe("listeners and events", () => {
  const battery = createDeviceCodec("band-qc-01").encode("battery");

  it("delivers notifications until the listener is removed", () => {
    const { host, at } = rig();
    const got: Outgoing[] = [];
    const listener = (o: Outgoing): void => void got.push(o);
    host.addNotifyListener(listener);
    host.write(host.uartWriteUuid(), battery);
    expect(got).toHaveLength(1);
    expect(got[0]?.charUuid).toBe(host.twin.codec.characteristic("uart.notify").uuid);
    host.removeNotifyListener(listener);
    host.removeNotifyListener(listener); // removing twice is quiet
    at(1);
    host.write(host.uartWriteUuid(), battery);
    expect(got).toHaveLength(1);
  });

  it("publishes log records, state and faults to subscribers, and a broken one does not stop the rest", () => {
    const { host } = rig();
    const events: HostEvent[] = [];
    host.subscribe(() => {
      throw new Error("broken subscriber");
    });
    const listener = (e: HostEvent): void => void events.push(e);
    host.subscribe(listener);
    host.write(host.uartWriteUuid(), battery);
    host.fault("latency", true, { latency_ms: 10 });
    expect(events.map((e) => e.type)).toEqual(["log", "log", "state", "fault", "log", "state"]);
    host.unsubscribe(listener);
    host.fault("latency", false);
    expect(events).toHaveLength(6);
  });

  it("tells link listeners about a drop and the return", () => {
    const { host, at } = rig();
    const seen: [boolean, string][] = [];
    const listener = (up: boolean, reason: string): void => void seen.push([up, reason]);
    host.addLinkListener(listener);
    host.write(host.uartWriteUuid(), createDeviceCodec("band-qc-01").encode("reboot"));
    expect(seen).toEqual([[false, "reboot"]]);
    at(1.5);
    host.pump();
    at(3);
    host.pump();
    expect(seen).toEqual([
      [false, "reboot"],
      [true, ""],
    ]);
    host.removeLinkListener(listener);
    host.fault("disconnect", true);
    expect(seen).toHaveLength(2);
  });
});

describe("the timer loop", () => {
  it("pumps on every tick until stopped", () => {
    vi.useFakeTimers();
    const { host } = rig();
    const pump = vi.spyOn(host, "pump");
    host.start(50);
    host.start(50); // a second start changes nothing
    vi.advanceTimersByTime(200);
    expect(pump).toHaveBeenCalledTimes(4);
    host.stop();
    host.stop();
    vi.advanceTimersByTime(500);
    expect(pump).toHaveBeenCalledTimes(4);
  });

  it("defaults to 50 ms, or the interval given to the host", () => {
    vi.useFakeTimers();
    const { host } = rig();
    const pump = vi.spyOn(host, "pump");
    host.start();
    vi.advanceTimersByTime(100);
    host.stop();
    expect(pump).toHaveBeenCalledTimes(2);
    expect(host.tickIntervalMs).toBe(50);
  });

  it("leaves a trace in the packet log when a tick fails, and carries on", () => {
    vi.useFakeTimers();
    const { host } = rig();
    const poll = vi.spyOn(host.link, "poll").mockImplementationOnce(() => {
      throw new TypeError("boom");
    });
    host.start(50);
    vi.advanceTimersByTime(100);
    host.stop();
    expect(poll).toHaveBeenCalledTimes(2);
    const rec = host.twin.log.records.find((r) => r.command === "host_error");
    expect(rec?.direction).toBe("fault");
    expect(rec?.summary).toBe("host error TypeError: boom");
    expect(rec?.note).toBe("the host loop caught an exception and carries on");
  });
});

describe("control messages", () => {
  it("rejects a speed Python's float() would reject", () => {
    const { host } = rig("band-qc-01", { r: `${HEADER}\n${sample(0)}` });
    expect(() => host.handleControl({ type: "recording", name: "r", speed: "abc" })).toThrow(
      "could not convert string to float: 'abc'",
    );
    host.handleControl({ type: "recording", name: "r", speed: "2" });
    expect(host.player?.speed).toBe(2);
  });

  it("says HostError for what the panel can get wrong", () => {
    const { host } = rig();
    expect(() => host.setField("nope", 1)).toThrow(HostError);
    expect(() => host.fault("nope", true)).toThrow(HostError);
    expect(() => host.play("nope")).toThrow(HostError);
    expect(() => host.read(host.twin.codec.characteristic("uart.write").uuid)).toThrow("is not a read characteristic");
  });
});
