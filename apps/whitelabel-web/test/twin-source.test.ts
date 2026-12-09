import { DEVICES, DEVICE_IDS } from "@moq1/sdk";
import { afterAll, describe, expect, it } from "vitest";
import { createTransport, InBrowserTransport, SimTransport } from "../src/transport";
import { ownHost, recordingLoaders } from "../src/transport/twin-host";
import { deviceFromSearch, isEmbedded, parentHost, twinSourceOf } from "../src/transport/twin-source";
import { TransportError } from "../src/transport/types";

const FIRST_BAND = DEVICE_IDS.find((id) => DEVICES[id].category === "band") ?? DEVICE_IDS[0];

describe("twinSourceOf", () => {
  it("keeps the WebSocket twin for local development", () => {
    expect(twinSourceOf("", undefined)).toEqual({ kind: "websocket" });
    expect(twinSourceOf("?lang=fr&brand=x", undefined)).toEqual({ kind: "websocket" });
    expect(twinSourceOf("?twin=nonsense", undefined)).toEqual({ kind: "websocket" });
  });

  it("uses the parent's twin for ?twin=parent, whatever the build", () => {
    expect(twinSourceOf("?twin=parent", undefined)).toEqual({ kind: "parent" });
    expect(twinSourceOf("?twin=parent&device=x", "browser")).toEqual({ kind: "parent" });
  });

  it("makes its own twin for ?twin=browser or the hosted build", () => {
    expect(twinSourceOf("?twin=browser", undefined)).toEqual({ kind: "browser", deviceId: FIRST_BAND });
    expect(twinSourceOf("", "browser")).toEqual({ kind: "browser", deviceId: FIRST_BAND });
    expect(twinSourceOf("?lang=pt", "browser")).toEqual({ kind: "browser", deviceId: FIRST_BAND });
  });

  it("ignores a build value other than browser", () => {
    expect(twinSourceOf("", "something")).toEqual({ kind: "websocket" });
  });
});

describe("deviceFromSearch", () => {
  it("takes a device of the SDK registry", () => {
    for (const id of DEVICE_IDS) expect(deviceFromSearch(`?device=${id}`)).toBe(id);
  });
  it("falls back to the first band for anything else", () => {
    expect(deviceFromSearch("")).toBe(FIRST_BAND);
    expect(deviceFromSearch("?device=not-a-device")).toBe(FIRST_BAND);
    expect(deviceFromSearch("?device=")).toBe(FIRST_BAND);
    expect(deviceFromSearch("?device=../../etc")).toBe(FIRST_BAND);
  });
});

describe("isEmbedded", () => {
  it("is on only for embed=1", () => {
    expect(isEmbedded("?embed=1")).toBe(true);
    expect(isEmbedded("?twin=parent&embed=1&lang=es")).toBe(true);
    expect(isEmbedded("")).toBe(false);
    expect(isEmbedded("?embed=0")).toBe(false);
    expect(isEmbedded("?embed=true")).toBe(false);
  });
});

describe("parentHost", () => {
  const host = {
    deviceId: "d",
    twin: { linkUp: true },
    write: () => undefined,
    read: () => new Uint8Array(),
    addNotifyListener: () => undefined,
    removeNotifyListener: () => undefined,
    addLinkListener: () => undefined,
    removeLinkListener: () => undefined,
  };

  it("returns the host the embedding page published", () => {
    expect(parentHost({ parent: { moq1Playground: { host, deviceId: "d" } } })).toBe(host);
  });

  it("fails, translated, when there is no parent, no handle or no usable host", () => {
    const attempts: { parent?: unknown }[] = [
      {},
      { parent: {} },
      { parent: { moq1Playground: {} } },
      { parent: { moq1Playground: { host: {} } } },
      { parent: { moq1Playground: { host: { ...host, write: 1 } } } },
    ];
    const self: { parent?: unknown } = {};
    self.parent = self; // a top-level page: its parent is itself
    attempts.push(self);
    for (const win of attempts) {
      let error: unknown;
      try {
        parentHost(win);
      } catch (e) {
        error = e;
      }
      expect(error).toBeInstanceOf(TransportError);
      expect(error).toMatchObject({ code: "twin", text: { key: "err.twinParentMissing" } });
    }
  });

  it("fails the same way when the parent is another origin and reading it throws", () => {
    const win = {
      get parent(): unknown {
        throw new Error("SecurityError");
      },
    };
    expect(() => parentHost(win)).toThrow(TransportError);
  });
});

describe("createTransport", () => {
  it("builds the transport the rules ask for", () => {
    const sim = { baseUrl: "ws://example.invalid/twin" };
    expect(createTransport("sim", sim, { search: "", build: undefined })).toBeInstanceOf(SimTransport);
    expect(createTransport("sim", undefined, { search: "?twin=browser", build: undefined })).toBeInstanceOf(InBrowserTransport);
    expect(createTransport("sim", undefined, { search: "", build: "browser" })).toBeInstanceOf(InBrowserTransport);
    expect(createTransport("sim", undefined, { search: "?twin=parent", build: undefined })).toBeInstanceOf(InBrowserTransport);
  });

  it("does not fall back to another source when the parent gives no twin", async () => {
    const t = createTransport("sim", undefined, { search: "?twin=parent", build: undefined });
    await expect(t.connect()).rejects.toMatchObject({ code: "twin" });
    expect(t.state()).toMatchObject({ status: "failed", failure: "twin" });
  });
});

describe("the app's own twin", () => {
  afterAll(async () => {
    const host = (await ownHost(FIRST_BAND as never)) as unknown as { stop(): void };
    host.stop();
  });

  it("connects, simulates the device asked for and plays the resting recording in a loop", async () => {
    const t = createTransport("sim", undefined, { search: `?twin=browser&device=${FIRST_BAND}`, build: undefined });
    await t.connect();
    expect(t.identity().deviceId).toBe(FIRST_BAND);
    const host = (await ownHost(FIRST_BAND as never)) as unknown as { snapshot(): { recording: { name: string } | null } };
    expect(host.snapshot().recording?.name).toBe("resting");
    // one host per page: a second transport shares it
    expect(await ownHost(FIRST_BAND as never)).toBe(await ownHost(FIRST_BAND as never));
    t.disconnect();
  });
});

describe("recordingLoaders", () => {
  it("picks the recordings of one device out of the repo's recordings folders", () => {
    const load = async () => "";
    const files = {
      "../../../../devices/band/dev-a/recordings/resting.jsonl": load,
      "../../../../devices/band/dev-a/recordings/workout.jsonl": load,
      "../../../../devices/ring/dev-b/recordings/resting.jsonl": load,
    };
    expect(Object.keys(recordingLoaders("dev-a", files)).sort()).toEqual(["resting", "workout"]);
    expect(Object.keys(recordingLoaders("dev-b", files))).toEqual(["resting"]);
    expect(recordingLoaders("dev-c", files)).toEqual({});
  });

  it("finds the real recordings at build time", () => {
    expect(Object.keys(recordingLoaders(FIRST_BAND as string))).toContain("resting");
  });
});
