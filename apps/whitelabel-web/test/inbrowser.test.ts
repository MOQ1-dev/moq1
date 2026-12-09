import vm from "node:vm";
import { createCodec, deviceSpec, DEVICE_IDS } from "@moq1/sdk";
import { createTwinHost, type TwinHost } from "@moq1/twin";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CMD } from "../src/names";
import { batteryOf } from "../src/readings";
import { Session } from "../src/session";
import { InBrowserTransport, type TwinHostLike } from "../src/transport/inbrowser";
import { TransportError } from "../src/transport/types";
import { flush } from "./helpers";

const DEVICE = DEVICE_IDS[0] as (typeof DEVICE_IDS)[number];
const codec = createCodec(deviceSpec(DEVICE));

/** Virtual seconds: the host's clock only moves when a test says so. */
let clock = 0;
let host: TwinHost;
let transport: InBrowserTransport;

beforeEach(() => {
  clock = 0;
  host = createTwinHost(DEVICE, { seed: 1, monotonic: () => clock });
  transport = new InBrowserTransport({ host });
});
afterEach(() => {
  transport.disconnect();
});

function batteryRequest(): { char: string; bytes: Uint8Array; notifyChar: string } {
  return {
    char: codec.writeCharacteristic(codec.framingOf(CMD.battery)).uuid,
    bytes: codec.encodeRequest(CMD.battery, {}),
    notifyChar: codec.notifyCharacteristic(codec.framingOf(CMD.battery)).uuid,
  };
}

describe("connect", () => {
  it("connects to a host you hand it, says which device it is and reports the link up", async () => {
    const states: string[] = [];
    const links: boolean[] = [];
    transport.onState((s) => states.push(s.status));
    transport.onLink((up) => links.push(up));
    const info = await transport.connect();
    expect(info).toEqual({ kind: "sim", name: DEVICE });
    expect(transport.kind).toBe("sim");
    expect(transport.identity()).toEqual({ deviceId: DEVICE });
    expect(states).toEqual(["connecting", "connected"]);
    expect(links).toEqual([true]);
  });

  it("resolves a host from a function when it connects", async () => {
    const make = vi.fn(async () => host);
    const lazy = new InBrowserTransport({ host: make });
    expect(make).not.toHaveBeenCalled();
    await lazy.connect();
    expect(make).toHaveBeenCalledOnce();
    expect(lazy.state().status).toBe("connected");
    lazy.disconnect();
  });

  it("fails with the error's code when no host can be made", async () => {
    const failing = new InBrowserTransport({
      host: async () => {
        throw new TransportError("twin", "no twin");
      },
    });
    await expect(failing.connect()).rejects.toMatchObject({ code: "twin" });
    expect(failing.state()).toMatchObject({ status: "failed", failure: "twin" });
  });

  it("starts as reconnecting when the host's link is already down", async () => {
    host.fault("disconnect", true);
    await transport.connect();
    expect(transport.state()).toMatchObject({ status: "reconnecting", attempt: 1 });
  });
});

describe("connect and disconnect racing", () => {
  /** Count the listeners a host has right now, by wrapping add and remove. */
  function counted() {
    const live = new Set<unknown>();
    const wrap = <F extends (fn: never) => void>(add: F, remove: F) => [
      ((fn: never) => (live.add(fn), add(fn))) as F,
      ((fn: never) => (live.delete(fn), remove(fn))) as F,
    ];
    [host.addNotifyListener, host.removeNotifyListener] = wrap(host.addNotifyListener.bind(host), host.removeNotifyListener.bind(host));
    [host.addLinkListener, host.removeLinkListener] = wrap(host.addLinkListener.bind(host), host.removeLinkListener.bind(host));
    return live;
  }

  it("attaches nothing when disconnect() runs before the host is ready", async () => {
    const live = counted();
    let release: (h: TwinHostLike) => void = () => undefined;
    const slow = new InBrowserTransport({ host: () => new Promise<TwinHostLike>((resolve) => (release = resolve)) });
    const connecting = slow.connect();
    const outcome = connecting.then(
      () => "connected",
      (e: unknown) => e,
    );
    slow.disconnect();
    release(host);
    expect(await outcome).toBeInstanceOf(TransportError);
    expect(live.size).toBe(0);
    expect(slow.state().status).toBe("disconnected");
    await expect(slow.write("c", new Uint8Array(1))).rejects.toMatchObject({ code: "unreachable" });
  });

  it("leaves exactly one listener pair when two connect() calls overlap", async () => {
    const live = counted();
    const releases: ((h: TwinHostLike) => void)[] = [];
    const slow = new InBrowserTransport({ host: () => new Promise<TwinHostLike>((resolve) => releases.push(resolve)) });
    const first = slow.connect().then(
      () => "connected",
      (e: unknown) => e,
    );
    const second = slow.connect();
    releases[0]?.(host); // the older call finishes first, and must attach nothing
    releases[1]?.(host);
    expect(await first).toBeInstanceOf(TransportError);
    await second;
    expect(live.size).toBe(2); // one notify listener and one link listener
    expect(slow.state().status).toBe("connected");
    slow.disconnect();
    expect(live.size).toBe(0);
  });

  it("a connect() that finds a host already attached detaches it first", async () => {
    const live = counted();
    await transport.connect();
    await transport.connect();
    expect(live.size).toBe(2);
  });
});

describe("a session over the transport", () => {
  it("subscribes, asks for the battery and decodes the host's answer", async () => {
    host.setField("battery", 42);
    const session = new Session(transport, codec);
    await transport.connect();
    try {
      await session.start();
      const answer = await session.request(CMD.battery);
      expect(batteryOf(answer as NonNullable<typeof answer>)).toEqual({ level: 42, charging: false });
      expect(session.conditions().battery?.level).toBe(42);
    } finally {
      session.dispose();
    }
  });
});

describe("notifications", () => {
  it("delivers only the characteristics the app subscribed to", async () => {
    const { char, bytes, notifyChar } = batteryRequest();
    const heard: string[] = [];
    transport.onNotify((c) => heard.push(c));
    await transport.connect();

    await transport.write(char, bytes); // not subscribed yet
    await flush();
    expect(heard).toEqual([]);

    await transport.subscribe(notifyChar);
    await transport.write(char, bytes);
    await flush();
    expect(heard).toEqual([notifyChar]);
  });

  it("matches characteristic uuids in any letter case", async () => {
    const { char, bytes, notifyChar } = batteryRequest();
    const heard: string[] = [];
    transport.onNotify((c) => heard.push(c));
    await transport.connect();
    await transport.subscribe(notifyChar.toUpperCase());
    await transport.write(char, bytes);
    await flush();
    expect(heard.length).toBe(1);
  });
});

describe("a fault that drops the link", () => {
  it("goes down with an attempt count, refuses writes, then comes back with its subscriptions", async () => {
    const { char, bytes, notifyChar } = batteryRequest();
    const heard: string[] = [];
    const links: boolean[] = [];
    transport.onNotify((c) => heard.push(c));
    transport.onLink((up) => links.push(up));
    await transport.connect();
    await transport.subscribe(notifyChar);

    host.fault("disconnect", true);
    await flush();
    expect(links).toEqual([true, false]);
    expect(transport.state()).toMatchObject({ status: "reconnecting", attempt: 1 });

    // while the link is down, write and read are rejected with a translated, "unreachable" error
    const down = await transport.write(char, bytes).catch((e: unknown) => e);
    expect(down).toBeInstanceOf(TransportError);
    expect(down).toMatchObject({ code: "unreachable", text: { key: "err.twinLinkDown" } });
    await expect(transport.read(char)).rejects.toMatchObject({ code: "unreachable" });

    // the host's clock reaches the reconnect time
    clock += 1.5;
    host.pump();
    await flush();
    expect(links).toEqual([true, false, true]);
    expect(transport.state()).toMatchObject({ status: "connected", attempt: 0 });

    // the subscription is still there
    await transport.write(char, bytes);
    await flush();
    expect(heard).toEqual([notifyChar]);
  });
});

describe("disconnect", () => {
  it("removes every listener it added and never stops a host it does not own", async () => {
    const added: unknown[] = [];
    const removed: unknown[] = [];
    const addNotify = host.addNotifyListener.bind(host);
    const addLink = host.addLinkListener.bind(host);
    host.addNotifyListener = (fn) => (added.push(fn), addNotify(fn));
    host.addLinkListener = (fn) => (added.push(fn), addLink(fn));
    const removeNotify = host.removeNotifyListener.bind(host);
    const removeLink = host.removeLinkListener.bind(host);
    host.removeNotifyListener = (fn) => (removed.push(fn), removeNotify(fn));
    host.removeLinkListener = (fn) => (removed.push(fn), removeLink(fn));
    const stop = vi.spyOn(host, "stop");
    host.start();
    try {
      const { char, bytes, notifyChar } = batteryRequest();
      const heard: string[] = [];
      const states: string[] = [];
      transport.onNotify((c) => heard.push(c));
      transport.onState((s) => states.push(s.status));
      await transport.connect();
      await transport.subscribe(notifyChar);
      transport.disconnect();

      expect(added.length).toBe(2);
      expect(new Set(removed)).toEqual(new Set(added));
      expect(stop).not.toHaveBeenCalled();
      expect(states.at(-1)).toBe("disconnected");

      // the host goes on and nothing reaches the old transport
      host.write(char, bytes);
      await flush();
      expect(heard).toEqual([]);
      await expect(transport.write(char, bytes)).rejects.toMatchObject({ code: "unreachable" });
    } finally {
      host.stop();
    }
  });

  it("does not deliver a notification that was already queued", async () => {
    const { char, bytes, notifyChar } = batteryRequest();
    const heard: string[] = [];
    transport.onNotify((c) => heard.push(c));
    await transport.connect();
    await transport.subscribe(notifyChar);
    const written = transport.write(char, bytes); // the answer is queued for a later task
    transport.disconnect();
    await written;
    await flush();
    expect(heard).toEqual([]);
  });
});

describe("bytes are copies in this realm", () => {
  /** A host that records what it is given and lets a test emit bytes. */
  function fakeHost() {
    let onNotify: ((out: { charUuid: string; data: ArrayLike<number> }) => void) | undefined;
    const written: ArrayLike<number>[] = [];
    const fake: TwinHostLike = {
      deviceId: DEVICE,
      twin: { linkUp: true },
      write: (_c, data) => void written.push(data),
      read: () => vm.runInNewContext("new Uint8Array([7, 8, 9])") as Uint8Array,
      addNotifyListener: (fn) => void (onNotify = fn),
      removeNotifyListener: () => void (onNotify = undefined),
      addLinkListener: () => undefined,
      removeLinkListener: () => undefined,
    };
    return { fake, written, emit: (out: { charUuid: string; data: ArrayLike<number> }) => onNotify?.(out) };
  }

  it("copies notifications, writes and reads, also from another window realm", async () => {
    const { fake, written, emit } = fakeHost();
    const t = new InBrowserTransport({ host: fake });
    const heard: Uint8Array[] = [];
    t.onNotify((_c, bytes) => heard.push(bytes));
    await t.connect();
    await t.subscribe("c1");

    // bytes made in another realm fail instanceof here: the app must hold its own copy
    const foreign = vm.runInNewContext("new Uint8Array([1, 2, 3])") as Uint8Array;
    expect(foreign instanceof Uint8Array).toBe(false);
    emit({ charUuid: "c1", data: foreign });
    await flush();
    expect(heard.length).toBe(1);
    expect(heard[0] instanceof Uint8Array).toBe(true);
    expect(Array.from(heard[0] as Uint8Array)).toEqual([1, 2, 3]);
    foreign[0] = 99; // the sender reuses its buffer
    expect((heard[0] as Uint8Array)[0]).toBe(1);

    const mine = new Uint8Array([4, 5]);
    await t.write("c1", mine);
    expect(written[0]).not.toBe(mine);
    mine[0] = 0; // the app reuses its buffer
    expect(Array.from(written[0] as ArrayLike<number>)).toEqual([4, 5]);

    const read = await t.read("c1");
    expect(read instanceof Uint8Array).toBe(true);
    expect(Array.from(read)).toEqual([7, 8, 9]);
    t.disconnect();
  });
});
