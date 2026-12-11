// The real-band mode with no radio: the twin behind a mocked navigator.bluetooth, read through the same
// Web Bluetooth link and SDK codec the page uses with a real band.

import { createCodec, deviceSpec, platformOf, scanFilter, type DeviceId } from "@moq1/sdk";
import { createTwinHost, type TwinHost } from "@moq1/twin";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  RealBandClient,
  applyPacket,
  clockValues,
  emptyValues,
  foldToday,
  liveOverlay,
  textRead,
  type RealValues,
} from "../src/realband/client.ts";
import { REAL_RING_TABLES, REAL_TABLES, rt } from "../src/realband/i18n.ts";
import { LinkError, WebBluetoothLink, failureOf, webBluetooth } from "../src/realband/link.ts";
import {
  advertisedCategory,
  deviceOfKind,
  kindFilter,
  kindOf,
  knownDevice,
  remember,
  scanOptions,
  serviceLookup,
  standCategory,
} from "../src/realband/scan.ts";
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
      expect(bt.requests[0]).toEqual(scanOptions(deviceId, false));
      const snap = host.snapshot();
      expect(values().link_up).toBe(true);
      expect(values().battery).toBe(snap.battery);
      // only the version number of the texts is kept, never the texts
      expect(values().firmware).toEqual(textRead(snap.firmware));
      expect(values().hardware).toEqual(textRead(snap.hardware));
      expect(JSON.stringify(values())).not.toContain(snap.firmware);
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

  for (const deviceId of ["band-qc-01", "ring-qc-01"] as DeviceId[]) {
    it(`${deviceId}: reads today's activity once at connect, with the spec's day 0 request through the codec`, async () => {
      const host = twin(deviceId);
      const sent: string[] = [];
      host.subscribe((ev) => {
        if (ev.type === "log" && ev.record.direction === "in") sent.push(String(ev.record.command));
      });
      const { values } = await connect(deviceId, host);
      // steps, calories and distance come without waiting for a live report
      await until(() => values().steps !== null && values().calories !== null && values().distance !== null);
      expect(values().steps).not.toBeNull();
      expect(values().calories).not.toBeNull();
      expect(values().distance).not.toBeNull();
      expect(sent.filter((c) => c === "steps_history")).toHaveLength(1);
      // the request is the spec's own example for today (day 0), not hand-written bytes
      const codec = createCodec(deviceSpec(deviceId));
      const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join(" ");
      expect(hex(codec.encodeRequest("steps_history", { day_offset: 0 }))).toBe("43 00 0f 00 5f 01 00 00 00 00 00 00 00 00 00 b2");
    });
  }

  it("the studio preview's own link to the twin does not read the steps history", async () => {
    const host = twin("band-qc-01");
    const sent: string[] = [];
    host.subscribe((ev) => {
      if (ev.type === "log" && ev.record.direction === "in") sent.push(String(ev.record.command));
    });
    const bt = twinBluetooth(host, "band-qc-01");
    const link = await WebBluetoothLink.open(bt, scanOptions("band-qc-01", false), serviceLookup("band-qc-01"));
    const client = new RealBandClient(link, createCodec(deviceSpec("band-qc-01")), { answerMs: 1500, readToday: false });
    clients.push(client);
    await client.start();
    await new Promise((r) => setTimeout(r, 300));
    expect(sent).toContain("realtime_start");
    expect(sent).not.toContain("steps_history");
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
    const downs: { final: boolean; reason: string }[] = [];
    client.on((ev) => {
      if (ev.type === "down") downs.push(ev);
    });
    bt.drop();
    expect(values().link_up).toBe(false);
    // our own drop carries no English text: the panel words it in the picked language and device
    expect(downs).toEqual([expect.objectContaining({ final: false, reason: "" })]);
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

  for (const [deviceId, service, other] of [
    ["band-qc-01", FE00, "ring"],
    ["ring-qc-01", FEE7, "band"],
  ] as const) {
    it(`${deviceId}: ONE filter (its 16-bit service ${service.slice(0, 8)} and the manufacturer data) and the optional services`, () => {
      const options = scanOptions(deviceId, false);
      if (!("filters" in options)) throw new Error("expected filters");
      expect(options.filters).toEqual([
        { services: [service], manufacturerData: [{ companyIdentifier: 0x1234, dataPrefix: Uint8Array.from([0xfe, 0xe7]) }] },
      ]);
      // built from the SDK's scan data, with no name prefix anywhere
      const scan = scanFilter(platformOf(deviceId));
      expect(options.filters[0]).toEqual(kindFilter(deviceId));
      expect(JSON.stringify(options)).not.toMatch(/namePrefix/);
      expect(options.optionalServices).toEqual([...scan.optionalServices]);
      // every service of the unit is declared up front, since it shows them only after connecting
      for (const svc of deviceSpec(deviceId).gatt.services) expect(options.optionalServices).toContain(svc.uuid.toLowerCase());
      expect(options.optionalServices).toHaveLength(deviceSpec(deviceId).gatt.services.length);
      // a unit of the other kind is not listed (the chooser has nothing of this kind to show)
      expect(filterFits(options.filters[0]!, advertisementOf(deviceId))).toBe(true);
      expect(filterFits(options.filters[0]!, advertisementOf(deviceId, false, other))).toBe(false);
    });

    it(`${deviceId}: advertises ${service.slice(0, 8)} and manufacturer data, not the platform service, and is found by that filter only`, async () => {
      const adv = advertisementOf(deviceId);
      expect(adv.uuids).toEqual([service]);
      expect([...(adv.manufacturerData.get(0x1234) ?? []).slice(0, 2)]).toEqual([0xfe, 0xe7]);
      const uart = deviceSpec(deviceId).gatt.services[0]!.uuid;
      expect(filterFits({ services: [uart] }, adv)).toBe(false);
      // a chooser asking only for the platform service lists nothing, as on the real units
      const bt = twinBluetooth(twin(deviceId), deviceId);
      await expect(bt.requestDevice({ filters: [{ services: [uart] }], optionalServices: [] })).rejects.toMatchObject({ name: "NotFoundError" });
      // the twin advertises the platform service as well
      expect(filterFits({ services: [uart] }, advertisementOf(deviceId, true))).toBe(true);
      // the chooser of the other kind finds nothing of this unit
      const wrong = twinBluetooth(twin(deviceId), deviceId, { advertiseKind: other });
      await expect(wrong.requestDevice(scanOptions(deviceId, false))).rejects.toMatchObject({ name: "NotFoundError" });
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

  it("the ring wording has the same keys in four languages, all lowercase, and every key is a real key", () => {
    const keys = Object.keys(REAL_RING_TABLES.en).sort();
    for (const [lang, table] of Object.entries(REAL_RING_TABLES)) {
      expect(Object.keys(table).sort(), lang).toEqual(keys);
      for (const [k, text] of Object.entries(table)) {
        expect(text.trim(), `${lang}.${k}`).not.toBe("");
        expect(text, `${lang}.${k}`).not.toMatch(/[A-Z]/);
        expect(k in REAL_TABLES[lang as keyof typeof REAL_TABLES], `${lang}.${k}`).toBe(true);
      }
    }
  });

  it("every label that names the device follows the picked device, in four languages", () => {
    for (const lang of ["en", "pt", "es", "fr"] as const) {
      for (const key of ["heading", "connect", "valuesAria", "follow", "close", "mouse", "allDevices"] as const) {
        expect(rt(lang, key, undefined, "ring"), `${lang}.${key}`).not.toBe(rt(lang, key, undefined, "band"));
      }
    }
    expect(rt("en", "heading", undefined, "ring")).toBe("real ring");
    expect(rt("en", "connect", undefined, "ring")).toBe("connect a real ring");
    expect(rt("en", "connect", undefined, "band")).toBe("connect a real band");
    expect(rt("fr", "connect", undefined, "ring")).toBe("connecter une bague réelle");
    expect(rt("pt", "connect", undefined, "ring")).toBe("conectar um anel real");
    expect(rt("es", "connect", undefined, "ring")).toBe("conectar un anillo real");
    // nothing in the ring wording says "band" (or its translations) as the device
    for (const [lang, word] of [["en", "band"], ["pt", "pulseira"], ["es", "pulsera"], ["fr", "bracelet"]] as const) {
      for (const [key, text] of Object.entries(REAL_RING_TABLES[lang])) expect(text, `${lang}.${key}`).not.toContain(word);
    }
  });

  it("the ring says on the finger, never on the wrist, in every language", () => {
    expect(rt("pt", "worn", undefined, "ring")).toBe("no dedo");
    expect(rt("pt", "notWorn", undefined, "ring")).toBe("fora do dedo");
    expect(rt("pt", "worn", undefined, "band")).toBe("no pulso");
    for (const lang of ["en", "pt", "es", "fr"] as const) {
      for (const key of ["worn", "notWorn"] as const) expect(rt(lang, key, undefined, "ring"), `${lang}.${key}`).not.toMatch(/pulso|wrist|poignet|muñeca/);
    }
    expect(rt("es", "worn", undefined, "ring")).toBe("puesto");
    expect(rt("fr", "notWorn", undefined, "ring")).toBe("non portée");
  });

  it("a drop sentence reads well with and without the browser's own reason", () => {
    for (const lang of ["en", "pt", "es", "fr"] as const) {
      for (const kind of ["band", "ring"]) {
        for (const key of ["lost", "lostFinal"] as const) {
          const plain = rt(lang, key, { reason: "" }, kind);
          expect(plain, `${lang}.${kind}.${key}`).not.toMatch(/[{}()]/);
          expect(rt(lang, key, { reason: " (gatt busy)" }, kind)).toContain("(gatt busy)");
        }
      }
    }
    expect(rt("en", "lost", { reason: "" }, "ring")).toBe("the ring disconnected. trying again...");
  });

  it("the switch line and the held-as-a-mouse fix say what to do, in four languages", () => {
    expect(rt("en", "switched", { kind: rt("en", "kindRing"), device: "ring-qc-01" })).toBe("this is a ring: switched to ring-qc-01");
    for (const lang of ["en", "pt", "es", "fr"] as const) {
      expect(rt(lang, "mouse", undefined, "band")).toMatch(/mac/);
      expect(rt(lang, "mouse", undefined, "band")).toMatch(/bluetooth/);
      expect(rt(lang, "mouse", undefined, "ring")).toMatch(/bluetooth/);
      expect(rt(lang, "reconnect", { name: "moq1 band 1" })).toContain("moq1 band 1");
    }
    expect(rt("en", "mouse", undefined, "band")).toBe(
      "no band found. if a mac used this band before, it may hold it as a mouse: turn bluetooth off and on on that mac, or pick the band in the system bluetooth list, then try again.",
    );
  });
});

describe("version texts: only a neutral line and a version number", () => {
  it("keeps the version number and nothing else", () => {
    expect(textRead("XX99_V2.00.37_240101")).toEqual({ version: "2.00.37" });
    expect(textRead("XX1.2_V2.00.37")).toEqual({ version: "2.00.37" });
    expect(textRead("XX1.2_V2.00.37").version).not.toContain("1.2");
    // a dotted number with no "v" marker is no version: it may be part of the model code
    expect(textRead("XX1.2_3.4")).toEqual({ version: null });
    expect(textRead("twin-fw-0.1.0")).toEqual({ version: null });
    expect(textRead("XX99_240101")).toEqual({ version: null });
    expect(textRead("")).toEqual({ version: null });
    expect(JSON.stringify(textRead("XX99_V2.00.37_240101"))).not.toContain("XX99");
  });

  it("a client given a fake firmware text keeps no trace of it", async () => {
    const host = twin("band-qc-01");
    const { values } = await connect("band-qc-01", host);
    const fake = "XX99_V2.00.37_240101";
    const next = applyPacket(values(), { command: "firmware_version", fields: { version: fake } } as never);
    expect(JSON.stringify(next)).not.toContain(fake);
    expect(JSON.stringify(values())).not.toContain("XX99");
  });
});

describe("today's activity", () => {
  const slot = (index: number, count: number, steps: number, calories: number, distance: number) =>
    ({ command: "steps_history", kind: "slot", fields: { packet_index: index, packet_count: count, steps, calories, distance } }) as never;

  it("sums the slots of day 0 and finishes on the last slot", () => {
    let acc = foldToday(null, { command: "steps_history", kind: "header", fields: { packet_count: 3 } } as never);
    expect(acc).toEqual({ acc: { steps: 0, calories: 0, distance: 0 }, done: null });
    acc = foldToday(acc.acc, slot(0, 3, 10, 2, 5));
    acc = foldToday(acc.acc, slot(1, 3, 20, 3, 7));
    expect(acc.done).toBeNull();
    acc = foldToday(acc.acc, slot(2, 3, 30, 5, 11));
    expect(acc).toEqual({ acc: null, done: { steps: 60, calories: 10, distance: 23 } });
  });

  it("no data means zero for today, and other commands change nothing", () => {
    expect(foldToday(null, { command: "steps_history", kind: "no_data", fields: {} } as never).done).toEqual({ steps: 0, calories: 0, distance: 0 });
    const running = { steps: 5, calories: 1, distance: 2 };
    expect(foldToday(running, { command: "battery", fields: { level: 50 } } as never)).toEqual({ acc: running, done: null });
  });
});

describe("which kind a unit is", () => {
  const FEE7 = "0000fee7-0000-1000-8000-00805f9b34fb";
  const FE00 = "0000fe00-0000-1000-8000-00805f9b34fb";

  it("the stand name map says it by the name's last 4 hex digits; the advertisement says it by the 16-bit service", () => {
    expect(standCategory("XX_B65A")).toBe("ring");
    expect(standCategory("XX_AD96")).toBe("band");
    expect(standCategory("XX_0001")).toBeNull();
    expect(standCategory(undefined)).toBeNull();
    expect(advertisedCategory({ uuids: [FEE7] })).toBe("ring");
    expect(advertisedCategory({ uuids: [FE00] })).toBe("band");
    expect(advertisedCategory({ uuids: [] })).toBeNull();
    expect(deviceOfKind("band-qc-01", "ring")).toBe("ring-qc-01");
    expect(deviceOfKind("ring-qc-01", "band")).toBe("band-qc-01");
  });

  it("the names map wins when both are known", () => {
    expect(kindOf("XX_AD96", "ring")).toBe("band");
    expect(kindOf("XX_B65A", "band")).toBe("ring");
    expect(kindOf("XX_0001", "ring")).toBe("ring");
    expect(kindOf("XX_0001", null)).toBeNull();
  });

  it("the link hears the advertisement while it connects, in a browser that has watchAdvertisements", async () => {
    const host = twin("band-qc-01");
    // a unit that is not in the names map and advertises the ring service, found by "every nearby device"
    const bt = twinBluetooth(host, "band-qc-01", { name: "XX_0001", watch: true, advertiseKind: "ring" });
    const link = await WebBluetoothLink.open(bt, scanOptions("band-qc-01", true), serviceLookup("band-qc-01"), advertisedCategory);
    expect(link.advertised).toBe("ring");
    expect(kindOf(link.name, link.advertised)).toBe("ring");
    link.close();
    // a browser with no watchAdvertisements gives nothing, and the connection still works
    const quiet = twinBluetooth(host, "band-qc-01", { name: "XX_0001", advertiseKind: "ring" });
    const link2 = await WebBluetoothLink.open(quiet, scanOptions("band-qc-01", true), serviceLookup("band-qc-01"), advertisedCategory);
    expect(link2.advertised).toBeNull();
    link2.close();
  });
});

describe("a unit the system holds as a mouse", () => {
  it("is offered for reconnecting when this site was allowed it before and its kind matches", async () => {
    const host = twin("band-qc-01");
    const bt = twinBluetooth(host, "band-qc-01", { known: true, name: "XX_AD96" });
    const found = await knownDevice(bt, "band-qc-01");
    expect(found?.name).toBe("XX_AD96");
    // no chooser: the GATT link of the remembered device is opened directly
    const link = await WebBluetoothLink.connectTo(found!, serviceLookup("band-qc-01"));
    expect(bt.requests).toHaveLength(0);
    const client = new RealBandClient(link, createCodec(deviceSpec("band-qc-01")), { answerMs: 1500 });
    clients.push(client);
    await client.start();
    expect(client.current().link_up).toBe(true);
    // the same device is not offered to the ring's panel
    expect(await knownDevice(bt, "ring-qc-01")).toBeNull();
  });

  it("a device with no entry in the names map is offered when this tab learned its kind", async () => {
    const bt = twinBluetooth(twin("ring-qc-01"), "ring-qc-01", { known: true, name: "XX_0002", id: "unit-a" });
    expect(await knownDevice(bt, "ring-qc-01")).toBeNull();
    remember("unit-a", "ring");
    expect((await knownDevice(bt, "ring-qc-01"))?.name).toBe("XX_0002");
  });

  it("nothing is offered, and nothing breaks, with getDevices absent, empty or failing", async () => {
    const host = twin("band-qc-01");
    expect(await knownDevice(twinBluetooth(host, "band-qc-01"), "band-qc-01")).toBeNull(); // absent
    expect(await knownDevice(twinBluetooth(host, "band-qc-01", { knownEmpty: true }), "band-qc-01")).toBeNull();
    const failing = { getDevices: async () => Promise.reject(Object.assign(new Error("x"), { name: "NotAllowedError" })) };
    expect(await knownDevice(failing, "band-qc-01")).toBeNull();
  });

  it("a chooser that finds nothing (NotFoundError) and a reconnect that fails are told apart from a refusal", async () => {
    const host = twin("band-qc-01");
    const none = twinBluetooth(host, "band-qc-01", { rejectWith: "NotFoundError" });
    await expect(WebBluetoothLink.open(none, scanOptions("band-qc-01", false), serviceLookup("band-qc-01"))).rejects.toMatchObject({ failure: "cancelled" });
    // a remembered device whose GATT link cannot be opened
    const gone = twinBluetooth(host, "band-qc-01", { known: true });
    const device = (await gone.getDevices!())[0]!;
    const broken = { ...device, gatt: { ...device.gatt!, connect: async () => Promise.reject(Object.assign(new Error("x"), { name: "NetworkError" })) } };
    await expect(WebBluetoothLink.connectTo(broken as never, serviceLookup("band-qc-01"))).rejects.toMatchObject({ failure: "lost" });
  });
});
