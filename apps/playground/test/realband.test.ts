// The real-band mode with no radio: the twin behind a mocked navigator.bluetooth, read through the same
// Web Bluetooth link and SDK codec the page uses with a real band.

import { createCodec, deviceSpec, platformOf, requestDeviceOptions, type DeviceId } from "@moq1/sdk";
import { createTwinHost, type TwinHost } from "@moq1/twin";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RealBandClient, applyPacket, clockValues, emptyValues, liveOverlay, type RealValues } from "../src/realband/client.ts";
import { REAL_TABLES } from "../src/realband/i18n.ts";
import { LinkError, WebBluetoothLink, failureOf, webBluetooth } from "../src/realband/link.ts";
import { scanOptions, serviceLookup } from "../src/realband/scan.ts";
import { advertisementOf, filterFits, twinBluetooth } from "./twin-bluetooth.ts";

const hosts: TwinHost[] = [];
const clients: RealBandClient[] = [];

afterEach(async () => {
  for (const c of clients.splice(0)) await c.stop();
  for (const h of hosts.splice(0)) h.stop();
});

function twin(deviceId: DeviceId): TwinHost {
  const host = createTwinHost(deviceId, { seed: 1 });
  host.start(20);
  hosts.push(host);
  return host;
}

async function until(check: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function connect(deviceId: DeviceId, host: TwinHost, opts: Parameters<typeof twinBluetooth>[2] = {}) {
  const bt = twinBluetooth(host, deviceId, opts);
  const link = await WebBluetoothLink.open(bt, scanOptions(deviceId, false), serviceLookup(deviceId));
  const client = new RealBandClient(link, createCodec(deviceSpec(deviceId)), { answerMs: 1500 });
  clients.push(client);
  let values: RealValues = emptyValues();
  client.on((ev) => {
    if (ev.type === "values") values = ev.values;
  });
  await client.start();
  return { bt, link, client, values: () => values };
}

describe("the real band, with the twin behind a mocked navigator.bluetooth", () => {
  for (const deviceId of ["band-qc-01", "ring-qc-01"] as DeviceId[]) {
    it(`${deviceId}: asks with the spec's scan filter and reads battery, versions and live heart rate`, async () => {
      const host = twin(deviceId);
      const { bt, values } = await connect(deviceId, host);
      expect(bt.requests[0]).toEqual(requestDeviceOptions(platformOf(deviceId)));
      const snap = host.snapshot();
      expect(values().link_up).toBe(true);
      expect(values().battery).toBe(snap.battery);
      expect(values().firmware).toBe(snap.firmware);
      expect(values().hardware).toBe(snap.hardware);
      await until(() => values().heart_rate > 0);
      expect(values().heart_rate).toBe(host.snapshot().heart_rate);
      expect(values().worn).toBe(true);
    });
  }

  it("follows the twin: a new heart rate and a not-worn band come through the bytes", async () => {
    const host = twin("band-qc-01");
    const { values } = await connect("band-qc-01", host);
    await until(() => values().heart_rate > 0);
    host.setField("heart_rate", 97);
    await until(() => values().heart_rate === 97);
    host.fault("not_worn", true);
    await until(() => values().worn === false);
    expect(values().heart_rate).toBe(0);
  });

  it("gets today's steps from the band's activity report", async () => {
    const host = twin("band-qc-01");
    const { values } = await connect("band-qc-01", host);
    host.setField("steps", 4321);
    await until(() => values().steps === 4321);
    expect(values().distance).not.toBeNull();
  });

  it("sets the clock and starts the live measurement with spec names only", async () => {
    const host = twin("band-qc-01");
    const commands: string[] = [];
    host.subscribe((ev) => {
      if (ev.type === "log" && ev.record.direction === "in") commands.push(String(ev.record.command));
    });
    await connect("band-qc-01", host);
    await until(() => commands.includes("realtime_start"));
    expect(commands.slice(0, 2)).toEqual(["set_time", "battery"]);
  });

  it("a dropped link comes back without the chooser", async () => {
    const host = twin("band-qc-01");
    const { bt, client, values } = await connect("band-qc-01", host);
    const downs: { final: boolean }[] = [];
    client.on((ev) => {
      if (ev.type === "down") downs.push(ev);
    });
    bt.drop();
    expect(values().link_up).toBe(false);
    expect(downs).toEqual([expect.objectContaining({ final: false })]);
    await until(() => values().link_up, 4000);
    expect(bt.requests).toHaveLength(1);
    await until(() => values().heart_rate > 0);
  });

  it("a drop during the set-up leaves no keep-alive running after disconnect", async () => {
    const host = twin("band-qc-01");
    const bt = twinBluetooth(host, "band-qc-01");
    const link = await WebBluetoothLink.open(bt, scanOptions("band-qc-01", false), serviceLookup("band-qc-01"));
    const client = new RealBandClient(link, createCodec(deviceSpec("band-qc-01")), { answerMs: 300, keepaliveMs: 40 });
    clients.push(client);
    const starting = client.start();
    queueMicrotask(() => bt.drop()); // the link goes while the start-up requests run
    await starting;
    await until(() => client.current().link_up, 4000); // the retry brings it back and sets up again
    await until(() => client.current().heart_rate > 0);
    await client.stop();
    const asked = vi.spyOn(client, "request");
    await new Promise((r) => setTimeout(r, 300));
    expect(asked).not.toHaveBeenCalled();
    expect(bt.connected()).toBe(false);
  });

  it("disconnect stops the measurement and closes the link", async () => {
    const host = twin("band-qc-01");
    const { bt, client } = await connect("band-qc-01", host);
    await client.stop();
    expect(bt.connected()).toBe(false);
    expect(bt.writes.length).toBeGreaterThan(0);
    expect(client.current().link_up).toBe(false);
  });

  it("a closed chooser and a band without the spec's service are told apart", async () => {
    const host = twin("band-qc-01");
    const cancelled = twinBluetooth(host, "band-qc-01", { rejectWith: "NotFoundError" });
    await expect(WebBluetoothLink.open(cancelled, scanOptions("band-qc-01", false), serviceLookup("band-qc-01"))).rejects.toMatchObject({
      failure: "cancelled",
    });
    const denied = twinBluetooth(host, "band-qc-01", { rejectWith: "SecurityError" });
    await expect(WebBluetoothLink.open(denied, scanOptions("band-qc-01", false), serviceLookup("band-qc-01"))).rejects.toMatchObject({
      failure: "denied",
    });
    const uart = deviceSpec("band-qc-01").gatt.services[0]!.uuid;
    const other = twinBluetooth(host, "band-qc-01", { withoutService: uart });
    const link = await WebBluetoothLink.open(other, scanOptions("band-qc-01", false), serviceLookup("band-qc-01"));
    const client = new RealBandClient(link, createCodec(deviceSpec("band-qc-01")), { answerMs: 300 });
    clients.push(client);
    await expect(client.start()).rejects.toBeInstanceOf(LinkError);
    await expect(client.start()).rejects.toMatchObject({ failure: "services" });
  });
});

describe("finding a unit the way real ones advertise", () => {
  const FE00 = "0000fe00-0000-1000-8000-00805f9b34fb";
  const FEE7 = "0000fee7-0000-1000-8000-00805f9b34fb";

  it("the chooser options carry the manufacturer-data filter, both 16-bit services, the platform service and the optional services", () => {
    const options = scanOptions("band-qc-01", false);
    if (!("filters" in options)) throw new Error("expected filters");
    const uart = deviceSpec("band-qc-01").gatt.services[0]!.uuid;
    expect(options.filters).toContainEqual({ services: [uart] });
    expect(options.filters).toContainEqual({ services: [FE00] });
    expect(options.filters).toContainEqual({ services: [FEE7] });
    expect(options.filters).toContainEqual({ manufacturerData: [{ companyIdentifier: 0x1234, dataPrefix: Uint8Array.from([0xfe, 0xe7]) }] });
    // every service of the unit is declared up front, since it shows them only after connecting
    for (const svc of deviceSpec("band-qc-01").gatt.services) expect(options.optionalServices).toContain(svc.uuid.toLowerCase());
    expect(options.optionalServices).toHaveLength(deviceSpec("band-qc-01").gatt.services.length);
  });

  for (const [deviceId, service] of [
    ["band-qc-01", FE00],
    ["ring-qc-01", FEE7],
  ] as const) {
    it(`${deviceId}: advertises ${service.slice(0, 8)} and manufacturer data, not the platform service, and is found by those filters only`, async () => {
      const adv = advertisementOf(deviceId);
      expect(adv.uuids).toEqual([service]);
      expect([...(adv.manufacturerData.get(0x1234) ?? []).slice(0, 2)]).toEqual([0xfe, 0xe7]);
      const options = scanOptions(deviceId, false);
      if (!("filters" in options)) throw new Error("expected filters");
      const uart = deviceSpec(deviceId).gatt.services[0]!.uuid;
      expect(options.filters.filter((f) => filterFits(f, adv)).length).toBe(2); // manufacturer data + its 16-bit service
      expect(filterFits({ services: [uart] }, adv)).toBe(false);
      // a chooser asking only for the platform service lists nothing, as on the real units
      const bt = twinBluetooth(twin(deviceId), deviceId);
      await expect(bt.requestDevice({ filters: [{ services: [uart] }], optionalServices: [] })).rejects.toMatchObject({ name: "NotFoundError" });
      // the twin advertises the platform service as well
      expect(filterFits({ services: [uart] }, advertisementOf(deviceId, true))).toBe(true);
    });
  }

  it("services show up after connecting: the platform service, the big-data service and device information", async () => {
    const bt = twinBluetooth(twin("band-qc-01"), "band-qc-01");
    const device = await bt.requestDevice(scanOptions("band-qc-01", false));
    const server = await device.gatt!.connect();
    const uuids = deviceSpec("band-qc-01").gatt.services.map((s) => s.uuid.toLowerCase());
    for (const prefix of ["6e40fff0", "de5bf728", "0000180a"]) expect(uuids.some((u) => u.startsWith(prefix)), prefix).toBe(true);
    for (const uuid of uuids) await expect(server.getPrimaryService(uuid)).resolves.toBeDefined();
  });
});

describe("scan options and errors", () => {
  it("'every nearby device' declares every service of the spec", () => {
    const all = scanOptions("band-qc-01", true);
    expect("acceptAllDevices" in all && all.acceptAllDevices).toBe(true);
    for (const svc of deviceSpec("band-qc-01").gatt.services) expect(all.optionalServices).toContain(svc.uuid.toLowerCase());
  });

  it("maps web bluetooth errors by phase", () => {
    const e = (name: string) => Object.assign(new Error(name), { name });
    expect(failureOf(e("NotFoundError"), "request")).toBe("cancelled");
    expect(failureOf(e("NotFoundError"), "gatt")).toBe("services");
    expect(failureOf(e("NotAllowedError"), "request")).toBe("denied");
    expect(failureOf(e("NetworkError"), "gatt")).toBe("lost");
    expect(failureOf(new Error("odd"), "gatt")).toBe("unknown");
  });

  it("is hidden where there is no web bluetooth", () => {
    expect(webBluetooth()).toBeUndefined();
  });
});

describe("pure parts", () => {
  it("the overlay for the studio carries only what the band said", () => {
    const v = { ...emptyValues(), link_up: true, heart_rate: 71 };
    expect(liveOverlay(v)).toEqual({ link_up: true, heart_rate: 71, charging: false });
    expect(liveOverlay({ ...v, steps: 10, battery: 50, worn: true })).toMatchObject({ steps: 10, battery: 50, worn: true });
  });

  it("set_time is local wall-clock time", () => {
    expect(clockValues(new Date(2026, 11, 12, 9, 5, 7))).toEqual({ year: 26, month: 12, day: 12, hour: 9, minute: 5, second: 7 });
  });

  it("a battery answer sets level and charging", () => {
    const next = applyPacket(emptyValues(), { command: "battery", kind: undefined, fields: { level: 42, charging: true } } as never);
    expect(next).toMatchObject({ battery: 42, charging: true });
  });
});

describe("words", () => {
  it("four languages, every key, lowercase", () => {
    const keys = Object.keys(REAL_TABLES.en).sort();
    for (const [lang, table] of Object.entries(REAL_TABLES)) {
      expect(Object.keys(table).sort(), lang).toEqual(keys);
      for (const [k, text] of Object.entries(table)) {
        expect(text.trim(), `${lang}.${k}`).not.toBe("");
        expect(text, `${lang}.${k}`).not.toMatch(/[A-Z]/);
      }
    }
  });
});
