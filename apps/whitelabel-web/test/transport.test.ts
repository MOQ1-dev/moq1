import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backoffDelay, DEFAULT_BACKOFF } from "../src/transport/backoff";
import { SimTransport, type WebSocketCtor } from "../src/transport/sim";
import { TransportError, type TransportState } from "../src/transport/types";
import { FakeWebSocket, flush } from "./helpers";

const BASE = "ws://app.test/twin";

function make(): SimTransport {
  return new SimTransport({ baseUrl: BASE, WebSocketCtor: FakeWebSocket as unknown as WebSocketCtor, timeoutMs: 1000 });
}

beforeEach(() => {
  vi.useFakeTimers();
  FakeWebSocket.reset();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("backoff", () => {
  it("grows by the factor and stops at the cap", () => {
    const delays = [1, 2, 3, 4, 5, 6, 7].map((n) => backoffDelay(n));
    expect(delays).toEqual([600, 1200, 2400, 4800, 8000, 8000, 8000]);
  });
  it("treats attempt 0 or negative as the first attempt and honours options", () => {
    expect(backoffDelay(0)).toBe(DEFAULT_BACKOFF.baseMs);
    expect(backoffDelay(-3)).toBe(DEFAULT_BACKOFF.baseMs);
    expect(backoffDelay(3, { baseMs: 100, factor: 3, maxMs: 500 })).toBe(500);
  });
});

describe("SimTransport connect", () => {
  it("reads the device from /control, opens /ble and reports connecting then connected", async () => {
    const t = make();
    const states: TransportState[] = [];
    t.onState((s) => states.push(s));
    const info = await t.connect();
    expect(info.kind).toBe("sim");
    expect(t.identity().deviceId).toBe("dev-1");
    expect(states.map((s) => s.status)).toEqual(["connecting", "connected"]);
    expect(FakeWebSocket.instances.map((w) => w.url)).toEqual([`${BASE}/control`, `${BASE}/ble`]);
  });

  it("rejects with code unreachable and a failed state when the twin cannot be reached", async () => {
    FakeWebSocket.twin.refuse = true;
    const t = make();
    const states: TransportState[] = [];
    t.onState((s) => states.push(s));
    await expect(t.connect()).rejects.toMatchObject({ code: "unreachable" });
    await expect(t.connect()).rejects.toBeInstanceOf(TransportError);
    expect(states.at(-1)).toMatchObject({ status: "failed", failure: "unreachable" });
    expect(FakeWebSocket.ble()).toHaveLength(0);
  });
});

describe("SimTransport bytes", () => {
  it("subscribes, writes hex, reads and delivers notifications as bytes", async () => {
    const t = make();
    await t.connect();
    const got: [string, number[]][] = [];
    t.onNotify((c, b) => got.push([c, [...b]]));
    await t.subscribe("char-a");
    const ws = FakeWebSocket.ble()[0] as FakeWebSocket;
    expect(ws.sent).toContainEqual({ op: "subscribe", char: "char-a" });

    await t.write("char-w", new Uint8Array([1, 171, 2]));
    expect(ws.sent).toContainEqual({ op: "write", char: "char-w", hex: "01 AB 02" });

    expect([...(await t.read("char-r"))]).toEqual([65, 66]);

    ws.serverSend({ op: "notify", char: "char-a", hex: "0A 0B" });
    expect(got).toEqual([["char-a", [10, 11]]]);
  });

  it("ignores bad JSON and bad hex without closing", async () => {
    const t = make();
    await t.connect();
    const got: unknown[] = [];
    t.onNotify((c, b) => got.push([c, b]));
    const ws = FakeWebSocket.ble()[0] as FakeWebSocket;
    ws.onmessage?.({ data: "not json" });
    ws.serverSend({ op: "notify", char: "x", hex: "zz" });
    expect(got).toEqual([]);
    expect(ws.readyState).toBe(1);
  });

  it("fails a write when not connected", async () => {
    const t = make();
    await expect(t.write("c", new Uint8Array([1]))).rejects.toMatchObject({ code: "unreachable" });
  });

  it("times out a read that gets no answer", async () => {
    const t = make();
    await t.connect();
    const ws = FakeWebSocket.ble()[0] as FakeWebSocket;
    ws.send = () => undefined; // the twin stays silent
    const read = t.read("c");
    const settled = expect(read).rejects.toBeInstanceOf(TransportError);
    await vi.advanceTimersByTimeAsync(1001);
    await settled;
  });
});

describe("SimTransport reconnect", () => {
  it("reconnects after the twin drops the link, restores subscriptions and reports the edges", async () => {
    const t = make();
    await t.connect();
    await t.subscribe("char-a");
    const states: TransportState[] = [];
    const links: [boolean, string | undefined][] = [];
    t.onState((s) => states.push(s));
    t.onLink((up, reason) => links.push([up, reason]));

    (FakeWebSocket.ble()[0] as FakeWebSocket).serverDrop("disconnect fault");
    expect(links).toEqual([[false, "disconnect fault"]]); // reported once, not twice
    expect(states.at(-1)).toMatchObject({ status: "reconnecting", attempt: 1 });

    await vi.advanceTimersByTimeAsync(599);
    expect(FakeWebSocket.ble()).toHaveLength(1); // still waiting
    await vi.advanceTimersByTimeAsync(2);
    await flush();
    expect(FakeWebSocket.ble()).toHaveLength(2);
    expect(FakeWebSocket.ble()[1]?.sent).toContainEqual({ op: "subscribe", char: "char-a" });
    expect(states.at(-1)).toMatchObject({ status: "connected", attempt: 0 });
    expect(links.at(-1)).toEqual([true, undefined]);
    expect(links).toHaveLength(2);
  });

  it("backs off while the twin stays away, then connects when it returns", async () => {
    const t = make();
    await t.connect();
    const states: TransportState[] = [];
    t.onState((s) => states.push(s));
    (FakeWebSocket.ble()[0] as FakeWebSocket).serverDrop();
    FakeWebSocket.twin.refuse = true;

    await vi.advanceTimersByTimeAsync(600); // attempt 1 fails
    expect(states.at(-1)).toMatchObject({ status: "reconnecting", attempt: 2 });
    await vi.advanceTimersByTimeAsync(1199);
    expect(states.at(-1)).toMatchObject({ attempt: 2 }); // second delay is 1200
    await vi.advanceTimersByTimeAsync(2);
    expect(states.at(-1)).toMatchObject({ status: "reconnecting", attempt: 3 });

    FakeWebSocket.twin.refuse = false;
    await vi.advanceTimersByTimeAsync(2400);
    await flush();
    expect(states.at(-1)).toMatchObject({ status: "connected" });
  });

  it("stops reconnecting after disconnect()", async () => {
    const t = make();
    await t.connect();
    (FakeWebSocket.ble()[0] as FakeWebSocket).serverDrop();
    t.disconnect();
    await vi.advanceTimersByTimeAsync(20000);
    expect(FakeWebSocket.ble()).toHaveLength(1);
    expect(t.state().status).toBe("disconnected");
  });

  it("fails reads that were waiting when the link dropped", async () => {
    const t = make();
    await t.connect();
    const ws = FakeWebSocket.ble()[0] as FakeWebSocket;
    ws.send = () => undefined;
    const read = t.read("c");
    const settled = expect(read).rejects.toBeInstanceOf(TransportError);
    ws.serverDrop();
    await settled;
  });
});
