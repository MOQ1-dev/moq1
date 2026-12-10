import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { failureOf, isWebBluetoothSupported, WebBluetoothTransport, type BluetoothLike } from "../src/transport/webbluetooth";
import type { TransportState } from "../src/transport/types";
import { flush } from "./helpers";

type Listener = (ev: { target: unknown }) => void;

class FakeChar {
  listeners: Listener[] = [];
  written: number[][] = [];
  started = false;
  properties = { writeWithoutResponse: true };
  constructor(readonly value: Uint8Array = new Uint8Array([72, 49])) {}
  async readValue() {
    return new DataView(this.value.buffer.slice(0));
  }
  async writeValueWithoutResponse(v: BufferSource) {
    this.written.push([...new Uint8Array(v as ArrayBuffer)]);
  }
  async startNotifications() {
    this.started = true;
  }
  addEventListener(_type: string, l: Listener) {
    this.listeners.push(l);
  }
  push(bytes: number[]) {
    for (const l of this.listeners) l({ target: { value: new DataView(new Uint8Array(bytes).buffer) } });
  }
}

class FakeServer {
  connected = false;
  connects = 0;
  chars = new Map<string, FakeChar>();
  async connect() {
    this.connected = true;
    this.connects += 1;
    this.chars.clear(); // a new connection gives new characteristic objects
    return this;
  }
  disconnect() {
    this.connected = false;
  }
  async getPrimaryService(uuid: string) {
    if (uuid !== "svc-1" && uuid !== "scan-1") throw new Error("no such service");
    return {
      getCharacteristic: async (c: string) => {
        let ch = this.chars.get(c);
        if (!ch) this.chars.set(c, (ch = new FakeChar()));
        return ch;
      },
    };
  }
}

function fakeBluetooth(server: FakeServer, name = "Band X") {
  const listeners: (() => void)[] = [];
  const device = {
    name,
    gatt: server,
    addEventListener: (_t: string, l: () => void) => listeners.push(l),
    removeEventListener: (_t: string, l: () => void) => listeners.splice(listeners.indexOf(l), 1),
  };
  const bluetooth = { requestDevice: vi.fn(async () => device) };
  return { bluetooth: bluetooth as unknown as BluetoothLike & typeof bluetooth, drop: () => listeners.slice().forEach((l) => l()) };
}

function make(bluetooth: BluetoothLike | undefined) {
  return new WebBluetoothTransport({
    requestOptions: { filters: [{ services: ["scan-1"] }], optionalServices: ["svc-1"] },
    platforms: [
      { id: "p-other", services: ["nope"] },
      { id: "p-1", services: ["scan-1"] },
    ],
    serviceOf: () => "svc-1",
    bluetooth,
  });
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("failureOf", () => {
  it("maps browser error names to what the UI explains", () => {
    const named = (n: string) => Object.assign(new Error("x"), { name: n });
    expect(failureOf(named("NotFoundError"), "request")).toBe("cancelled");
    expect(failureOf(named("SecurityError"), "request")).toBe("denied");
    expect(failureOf(named("NotAllowedError"), "gatt")).toBe("denied");
    expect(failureOf(named("NetworkError"), "gatt")).toBe("gatt");
    expect(failureOf(named("Other"), "gatt")).toBe("unknown");
  });

  it("treats NotFoundError as cancelled only from the chooser, not from GATT lookups", () => {
    const notFound = Object.assign(new Error("x"), { name: "NotFoundError" });
    expect(failureOf(notFound, "request")).toBe("cancelled");
    expect(failureOf(notFound, "gatt")).toBe("gatt");
  });
});

describe("WebBluetoothTransport", () => {
  it("fails as unsupported when the browser has no Web Bluetooth", async () => {
    const t = new WebBluetoothTransport({
      requestOptions: { filters: [], optionalServices: [] },
      platforms: [],
      serviceOf: () => undefined,
      bluetooth: undefined,
    });
    vi.stubGlobal("navigator", {});
    await expect(t.connect()).rejects.toMatchObject({ code: "unsupported" });
    expect(t.state()).toMatchObject({ status: "failed", failure: "unsupported" });
    vi.unstubAllGlobals();
  });

  it.each([
    ["NotFoundError", "cancelled"],
    ["SecurityError", "denied"],
    ["NotAllowedError", "denied"],
  ])("reports %s as %s", async (name, code) => {
    const bluetooth = { requestDevice: vi.fn().mockRejectedValue(Object.assign(new Error("no"), { name })) };
    const t = make(bluetooth as unknown as BluetoothLike);
    await expect(t.connect()).rejects.toMatchObject({ code });
    expect(t.state()).toMatchObject({ status: "failed", failure: code });
  });

  it("connects, learns the platform, writes, reads and delivers notifications", async () => {
    const server = new FakeServer();
    const { bluetooth } = fakeBluetooth(server);
    const t = make(bluetooth);
    const info = await t.connect();
    expect(info).toEqual({ kind: "ble", name: "Band X" });
    expect(t.identity()).toEqual({ name: "Band X", platform: "p-1" });

    const got: number[][] = [];
    t.onNotify((_c, b) => got.push([...b]));
    await t.subscribe("char-n");
    server.chars.get("char-n")?.push([1, 2, 3]);
    expect(got).toEqual([[1, 2, 3]]);

    await t.write("char-w", new Uint8Array([9, 8]));
    expect(server.chars.get("char-w")?.written).toEqual([[9, 8]]);
    expect([...(await t.read("char-r"))]).toEqual([72, 49]);
  });

  it("reports a NotFoundError from the GATT lookups as a gatt failure", async () => {
    const server = new FakeServer();
    server.getPrimaryService = async () => {
      throw Object.assign(new Error("no service"), { name: "NotFoundError" });
    };
    const { bluetooth } = fakeBluetooth(server);
    const t = make(bluetooth);
    await t.connect(); // platform detection swallows lookup errors
    await expect(t.write("char-w", new Uint8Array([1]))).rejects.toMatchObject({ name: "NotFoundError" });
    const failing = new FakeServer();
    failing.connect = async () => {
      throw Object.assign(new Error("gone"), { name: "NotFoundError" });
    };
    const t2 = make(fakeBluetooth(failing).bluetooth);
    await expect(t2.connect()).rejects.toMatchObject({ code: "gatt" });
    expect(t2.state()).toMatchObject({ status: "failed", failure: "gatt" });
  });

  it("disconnects the server and emits no connected when closed while gatt.connect is pending", async () => {
    const server = new FakeServer();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const realConnect = server.connect.bind(server);
    server.connect = async () => {
      await gate;
      return realConnect();
    };
    const { bluetooth } = fakeBluetooth(server);
    const t = make(bluetooth);
    const states: TransportState[] = [];
    const links: boolean[] = [];
    t.onState((s) => states.push(s));
    t.onLink((up) => links.push(up));
    const pending = t.connect();
    const outcome = expect(pending).rejects.toMatchObject({ code: "cancelled" });
    await flush();
    t.disconnect();
    release();
    await outcome;
    expect(server.connected).toBe(false);
    expect(states.some((s) => s.status === "connected")).toBe(false);
    expect(links).not.toContain(true);
  });

  it("abandons a reconnect that finishes after the transport was closed", async () => {
    const server = new FakeServer();
    const { bluetooth, drop } = fakeBluetooth(server);
    const t = make(bluetooth);
    await t.connect();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const realConnect = server.connect.bind(server);
    server.connect = async () => {
      await gate;
      return realConnect();
    };
    const links: boolean[] = [];
    t.onLink((up) => links.push(up));
    server.connected = false;
    drop();
    await vi.advanceTimersByTimeAsync(601);
    t.disconnect();
    release();
    await flush();
    expect(server.connected).toBe(false);
    expect(links).toEqual([false]);
    expect(t.state().status).toBe("disconnected");
  });

  it("adds one listener per characteristic even when subscribed twice", async () => {
    const server = new FakeServer();
    const { bluetooth } = fakeBluetooth(server);
    const t = make(bluetooth);
    await t.connect();
    const got: number[][] = [];
    t.onNotify((_c, b) => got.push([...b]));
    await t.subscribe("char-n");
    await t.subscribe("char-n");
    server.chars.get("char-n")?.push([7]);
    expect(got).toEqual([[7]]);
  });

  it("gives up after its reconnect attempts and reports a failed link, so the app can go back to the twin", async () => {
    const server = new FakeServer();
    const { bluetooth, drop } = fakeBluetooth(server);
    const t = new WebBluetoothTransport({
      requestOptions: { filters: [{ services: ["scan-1"] }], optionalServices: ["svc-1"] },
      platforms: [{ id: "p-1", services: ["scan-1"] }],
      serviceOf: () => "svc-1",
      bluetooth,
      maxReconnects: 2,
    });
    await t.connect();
    const states: TransportState[] = [];
    t.onState((s) => states.push(s));
    server.connect = async () => {
      throw Object.assign(new Error("out of range"), { name: "NetworkError" });
    };
    server.connected = false;
    drop();
    expect(states.at(-1)).toMatchObject({ status: "reconnecting", attempt: 1 });
    await vi.advanceTimersByTimeAsync(601);
    await flush();
    expect(states.at(-1)).toMatchObject({ status: "reconnecting", attempt: 2 });
    await vi.advanceTimersByTimeAsync(1201);
    await flush();
    expect(states.at(-1)).toMatchObject({ status: "failed", failure: "gatt", reason: "the band disconnected" });
    // it stopped: no further attempt is scheduled
    const count = states.length;
    await vi.advanceTimersByTimeAsync(20_000);
    await flush();
    expect(states.length).toBe(count);
  });

  it("treats a navigator.bluetooth without requestDevice as unsupported", () => {
    vi.stubGlobal("navigator", { bluetooth: {} });
    expect(isWebBluetoothSupported()).toBe(false);
    vi.stubGlobal("navigator", { bluetooth: { requestDevice: () => Promise.resolve() } });
    expect(isWebBluetoothSupported()).toBe(true);
    vi.unstubAllGlobals();
  });

  it("reconnects with backoff after the band disconnects and starts notifications again", async () => {
    const server = new FakeServer();
    const { bluetooth, drop } = fakeBluetooth(server);
    const t = make(bluetooth);
    await t.connect();
    await t.subscribe("char-n");
    const states: TransportState[] = [];
    const links: boolean[] = [];
    t.onState((s) => states.push(s));
    t.onLink((up) => links.push(up));

    server.connected = false;
    drop();
    expect(links).toEqual([false]);
    expect(states.at(-1)).toMatchObject({ status: "reconnecting", attempt: 1 });
    await vi.advanceTimersByTimeAsync(601);
    await flush();
    expect(server.connects).toBe(2);
    expect(states.at(-1)).toMatchObject({ status: "connected" });
    expect(links).toEqual([false, true]);
    expect(server.chars.get("char-n")?.started).toBe(true);
  });
});
