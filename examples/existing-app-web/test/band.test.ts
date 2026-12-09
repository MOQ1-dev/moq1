import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bytesToHex } from "@moq1/sdk";
import { Band } from "../src/band/band";
import { NOTIFY, bringUp, codec, socketFactory } from "./helpers";

let bands: Band[] = [];
function makeBand(extra: Partial<ConstructorParameters<typeof Band>[0]> = {}) {
  const f = socketFactory();
  const band = new Band({ url: "ws://test/twin/ble", socketFactory: f.make, ...extra });
  bands.push(band);
  return { band, ...f };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  bands.forEach((b) => b.stop());
  bands = [];
  vi.useRealTimers();
});

describe("Band: normal run", () => {
  it("subscribes, asks battery, then starts live heart rate, one command at a time", () => {
    const { band, sockets } = makeBand();
    band.start();
    const s = sockets[0]!;
    s.open();
    expect(s.sent[0]).toEqual({ op: "subscribe", char: NOTIFY });
    s.say({ op: "subscribed", char: NOTIFY });
    expect(s.names()).toEqual(["battery"]); // heart rate waits for the battery answer
    s.batteryAnswer(80);
    expect(s.names()).toEqual(["battery", "realtime_start"]);
    expect(s.commands()[1]?.fields).toMatchObject({ data_type: "heart_rate", action: "start" });
  });

  it("reports heart rate and battery from decoded packets", () => {
    const { band, sockets } = makeBand();
    band.start();
    bringUp(sockets[0]!, 64);
    sockets[0]!.heartRate(72);
    expect(band.snapshot).toMatchObject({ link: "connected", bpm: 72, battery: 64, charging: false, source: "twin" });
    expect(band.snapshot.bpmAt).not.toBeNull();
    sockets[0]!.heartRate(75);
    expect(band.snapshot.bpm).toBe(75);
  });

  it("takes battery changes the band reports on its own", () => {
    const { band, sockets } = makeBand();
    band.start();
    bringUp(sockets[0]!, 80);
    sockets[0]!.batteryReport(12, false);
    expect(band.snapshot.battery).toBe(12);
  });

  it("starts heart rate even if the battery never answers", () => {
    const { band, sockets } = makeBand();
    band.start();
    sockets[0]!.open();
    sockets[0]!.say({ op: "subscribed", char: NOTIFY });
    vi.advanceTimersByTime(2100);
    expect(sockets[0]!.names()).toEqual(["battery", "realtime_start"]);
  });

  it("sends the keep-alive and battery polls while connected", () => {
    const { band, sockets } = makeBand({ keepAliveMs: 1000, batteryPollMs: 3000 });
    band.start();
    bringUp(sockets[0]!);
    vi.advanceTimersByTime(3100);
    const names = sockets[0]!.names();
    expect(names.filter((n) => n === "realtime_keepalive").length).toBe(3);
    expect(names.filter((n) => n === "battery").length).toBe(2);
  });

  it("stop() stops the measurement, closes and does not reconnect", () => {
    const { band, sockets } = makeBand();
    band.start();
    bringUp(sockets[0]!);
    const first = sockets[0]!;
    band.stop();
    expect(first.names().at(-1)).toBe("realtime_stop");
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(band.snapshot.link).toBe("stopped");
  });
});

describe("Band: bad readings", () => {
  it("not worn and error codes are no reading, not a number", () => {
    const { band, sockets } = makeBand();
    band.start();
    bringUp(sockets[0]!);
    sockets[0]!.heartRate(0, "not_worn");
    expect(band.snapshot).toMatchObject({ bpm: null, hrProblem: "not_worn" });
    sockets[0]!.heartRate(0, "temporary_error");
    expect(band.snapshot).toMatchObject({ bpm: null, hrProblem: "error" });
    sockets[0]!.heartRate(71);
    expect(band.snapshot).toMatchObject({ bpm: 71, hrProblem: null });
  });

  it("an error code with a non-zero value is still not trusted", () => {
    const { band, sockets } = makeBand();
    band.start();
    bringUp(sockets[0]!);
    sockets[0]!.heartRate(99, "temporary_error");
    expect(band.snapshot.bpm).toBeNull();
  });

  it("value 0 with ok means no reading yet", () => {
    const { band, sockets } = makeBand();
    band.start();
    bringUp(sockets[0]!);
    sockets[0]!.heartRate(70);
    sockets[0]!.heartRate(0);
    expect(band.snapshot.bpm).toBeNull();
  });

  it("ignores a packet with a bad checksum and keeps the link", () => {
    const { band, sockets } = makeBand();
    band.start();
    bringUp(sockets[0]!);
    const good = codec.encodeResponse("realtime_start", { data_type: "heart_rate", error_code: "ok", value: 90 });
    const bad = Uint8Array.from(good);
    bad[15] = (bad[15]! + 1) & 0xff;
    sockets[0]!.notifyBytes(bad);
    expect(band.badPackets).toBe(1);
    expect(band.snapshot).toMatchObject({ link: "connected", bpm: null });
    sockets[0]!.say({ op: "notify", char: NOTIFY, hex: "zz" }); // not hex at all
    sockets[0]!.onmessage?.({ data: "not json" });
    expect(band.badPackets).toBe(3);
    sockets[0]!.notifyBytes(good);
    expect(band.snapshot.bpm).toBe(90);
  });

  it("ignores another characteristic's notification", () => {
    const { band, sockets } = makeBand();
    band.start();
    bringUp(sockets[0]!);
    const hr = codec.encodeResponse("realtime_start", { data_type: "heart_rate", error_code: "ok", value: 88 });
    sockets[0]!.say({ op: "notify", char: "de5bf729-d711-4e47-af26-65e3012a5dc7", hex: bytesToHex(hr) });
    expect(band.snapshot.bpm).toBeNull();
  });

  it("drops a reading that goes stale", () => {
    const { band, sockets } = makeBand({ staleMs: 5000 });
    band.start();
    bringUp(sockets[0]!);
    sockets[0]!.heartRate(72);
    vi.advanceTimersByTime(5100);
    expect(band.snapshot.bpm).toBeNull();
  });
});

describe("Band: dropped link", () => {
  it("clears the reading, reconnects and restarts the measurement", () => {
    const { band, sockets } = makeBand({ reconnectDelaysMs: [500, 1000] });
    band.start();
    bringUp(sockets[0]!, 50);
    sockets[0]!.heartRate(80);
    sockets[0]!.drop(); // what the twin's "disconnect" fault does
    expect(band.snapshot).toMatchObject({ link: "reconnecting", bpm: null });
    expect(band.snapshot.battery).toBe(50); // last known battery is kept
    vi.advanceTimersByTime(499);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(2);
    expect(sockets).toHaveLength(2);
    bringUp(sockets[1]!, 49);
    expect(sockets[1]!.names()).toEqual(["battery", "realtime_start"]);
    sockets[1]!.heartRate(82);
    expect(band.snapshot).toMatchObject({ link: "connected", bpm: 82, battery: 49, reconnects: 1 });
  });

  it("keeps trying with growing waits while the twin is away, then recovers", () => {
    const { band, sockets } = makeBand({ reconnectDelaysMs: [100, 200, 400] });
    band.start();
    sockets[0]!.onerror?.({});
    sockets[0]!.close(); // never opened: connection refused
    vi.advanceTimersByTime(100);
    expect(sockets).toHaveLength(2);
    sockets[1]!.close();
    vi.advanceTimersByTime(199);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);
    sockets[2]!.close();
    vi.advanceTimersByTime(400);
    expect(sockets).toHaveLength(4);
    sockets[3]!.close();
    vi.advanceTimersByTime(400); // the last wait repeats
    expect(sockets).toHaveLength(5);
    bringUp(sockets[4]!);
    sockets[4]!.heartRate(66);
    expect(band.snapshot).toMatchObject({ link: "connected", bpm: 66 });
  });

  it("a stale socket's events do not disturb the new one", () => {
    const { band, sockets } = makeBand({ reconnectDelaysMs: [10] });
    band.start();
    bringUp(sockets[0]!);
    sockets[0]!.drop();
    vi.advanceTimersByTime(10);
    bringUp(sockets[1]!);
    sockets[0]!.heartRate(150); // late packet from the dead link
    sockets[0]!.onclose?.({});
    expect(band.snapshot).toMatchObject({ link: "connected", bpm: null });
  });

  it("a link:false message alone clears the reading", () => {
    const { band, sockets } = makeBand();
    band.start();
    bringUp(sockets[0]!);
    sockets[0]!.heartRate(77);
    sockets[0]!.say({ op: "link", up: false, reason: "reboot" });
    expect(band.snapshot.bpm).toBeNull();
  });

  it("does not leave timers running after the link drops", () => {
    const { band, sockets } = makeBand({ keepAliveMs: 1000, reconnectDelaysMs: [60_000] });
    band.start();
    bringUp(sockets[0]!);
    const old = sockets[0]!;
    old.drop();
    const before = old.sent.length;
    vi.advanceTimersByTime(10_000);
    expect(old.sent.length).toBe(before);
  });
});

describe("Band: low battery", () => {
  it("shows a low level and charging state from the band", () => {
    const { band, sockets } = makeBand();
    band.start();
    bringUp(sockets[0]!, 80);
    sockets[0]!.batteryReport(5, false);
    expect(band.snapshot).toMatchObject({ battery: 5, charging: false });
    sockets[0]!.batteryReport(6, true);
    expect(band.snapshot).toMatchObject({ battery: 6, charging: true });
  });
});

describe("Band: spec facts it reports", () => {
  it("says which spec entries it relies on that are unknown", () => {
    const { band } = makeBand();
    expect(band.unknownFields).toContain("realtime_start.response.error_code");
    expect(band.confidence).not.toBe("verified");
  });
});
