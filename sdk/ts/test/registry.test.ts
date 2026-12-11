import { describe, expect, it } from "vitest";
import {
  CAPABILITY_IDS,
  DEVICE_IDS,
  PLATFORMS,
  PLATFORM_SPECS,
  availableCapabilities,
  createDeviceCodec,
  deviceCapabilities,
  devicesOfCategory,
  hasCapability,
  identifyDevice,
  matchAdvertisement,
  measuresFor,
  platformOf,
  requestDeviceOptions,
  scanFilter,
} from "../src";

describe("measures catalogue", () => {
  it("lists measures per device, with unique keys", () => {
    for (const id of DEVICE_IDS) {
      const keys = measuresFor(id).map((m) => m.key);
      expect(keys).toContain("heart_rate");
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it("keeps medical measures and menstruation off by default and tagged", () => {
    const list = measuresFor("band-qc-01");
    for (const key of ["blood_pressure", "blood_sugar", "ecg", "menstruation"]) {
      const m = list.find((x) => x.key === key);
      expect(m, key).toBeDefined();
      expect(m?.defaultEnabledInApps).toBe(false);
    }
    expect(list.find((x) => x.key === "blood_pressure")?.tags.estimate).toBe(true);
    expect(list.find((x) => x.key === "menstruation")?.tags.sensitive).toBe(true);
  });
});

describe("registry", () => {
  it("lists the band under its platform", () => {
    expect(DEVICE_IDS).toContain("band-qc-01");
    expect(platformOf("band-qc-01")).toBe("qc-wireless");
    expect(PLATFORMS["qc-wireless"].devices).toContain("band-qc-01");
  });

  it("builds the scan filter from the platform's gatt services", () => {
    const services = PLATFORM_SPECS["qc-wireless"].gatt.services;
    const uart = services.find((s) => s.name === "uart");
    const scan = scanFilter("qc-wireless");
    expect(scan.services).toEqual([uart?.uuid]);
    // every service of the platform is optional (a real unit does not advertise the platform
    // service, but exposes all of them after connecting)
    expect(scan.optionalServices).toEqual(services.map((s) => s.uuid));
    const options = requestDeviceOptions("qc-wireless");
    expect(options.filters).toEqual([
      { services: [...scan.services] },
      { manufacturerData: [{ companyIdentifier: 0x1234, dataPrefix: Uint8Array.from([0xfe, 0xe7]) }] },
      { services: ["0000fe00-0000-1000-8000-00805f9b34fb"] },
      { services: ["0000fee7-0000-1000-8000-00805f9b34fb"] },
    ]);
    expect(options.optionalServices).toEqual([...scan.optionalServices]);
    expect(scan.platformServiceAdvertised).toBe(false);
    for (const prefix of ["6e40fff0", "de5bf728", "0000180a"]) {
      expect(options.optionalServices.some((u) => u.startsWith(prefix)), prefix).toBe(true);
    }
  });

  it("with a category, requestDeviceOptions gives one filter: that service and the manufacturer data", () => {
    const manufacturerData = [{ companyIdentifier: 0x1234, dataPrefix: Uint8Array.from([0xfe, 0xe7]) }];
    const all = requestDeviceOptions("qc-wireless");
    const band = requestDeviceOptions("qc-wireless", "band");
    expect(band.filters).toEqual([{ services: ["0000fe00-0000-1000-8000-00805f9b34fb"], manufacturerData }]);
    expect(requestDeviceOptions("qc-wireless", "ring").filters).toEqual([
      { services: ["0000fee7-0000-1000-8000-00805f9b34fb"], manufacturerData },
    ]);
    expect(band.optionalServices).toEqual(all.optionalServices);
    // no category: as before
    expect(requestDeviceOptions("qc-wireless", undefined)).toEqual(all);
    expect(all.filters).toHaveLength(4);
    expect(() => requestDeviceOptions("qc-wireless", "watch")).toThrow(/no watch service/);
  });

  it("matches an advertisement and names the category from the 16-bit service", () => {
    const mfr = new Map([[0x1234, new DataView(Uint8Array.from([0xfe, 0xe7, 1, 2, 3, 4, 5, 6]).buffer)]]);
    const band = matchAdvertisement({ serviceUuids: ["0000FE00-0000-1000-8000-00805F9B34FB"], manufacturerData: mfr });
    expect(band).toMatchObject({ platform: "qc-wireless", category: "band", matchedBy: ["manufacturerData", "categoryService"] });
    expect(band?.devices).toEqual(devicesOfCategory("qc-wireless", "band"));
    const ring = matchAdvertisement({ serviceUuids: ["0000fee7-0000-1000-8000-00805f9b34fb"] }, "qc-wireless");
    expect(ring).toMatchObject({ category: "ring", matchedBy: ["categoryService"] });
    expect(ring?.devices).toContain("ring-qc-01");
    // manufacturer data alone proves the platform, not the category
    expect(matchAdvertisement({ manufacturerData: mfr })).toMatchObject({ category: null, devices: [] });
    // the platform service alone (the twin) matches without a category
    expect(matchAdvertisement({ serviceUuids: [...scanFilter("qc-wireless").services] })).toMatchObject({ matchedBy: ["service"], category: null });
  });

  it("does not match other advertisements", () => {
    expect(matchAdvertisement({})).toBeNull();
    expect(matchAdvertisement({ serviceUuids: ["0000180f-0000-1000-8000-00805f9b34fb"] })).toBeNull();
    const wrongPrefix = new Map([[0x1234, Uint8Array.from([0xfe, 0x00])]]);
    expect(matchAdvertisement({ manufacturerData: wrongPrefix })).toBeNull();
    const otherCompany = new Map([[0x4321, Uint8Array.from([0xfe, 0xe7])]]);
    expect(matchAdvertisement({ manufacturerData: otherCompany })).toBeNull();
    expect(matchAdvertisement({ serviceUuids: ["0000fe00-0000-1000-8000-00805f9b34fb"] }, "no-such" as never)).toBeNull();
  });

  it("has no identify rules for the band (no source for them)", () => {
    expect(identifyDevice({ name: "anything", hardwareRevision: "anything" })).toEqual([]);
  });
});

describe("capabilities", () => {
  it("covers every capability id for every device", () => {
    for (const id of DEVICE_IDS) {
      expect(Object.keys(deviceCapabilities(id)).sort()).toEqual([...CAPABILITY_IDS].sort());
    }
  });

  it("offers sleep to the band and not temperature, with a reason", () => {
    expect(hasCapability("band-qc-01", "sleep_history")).toBe(true);
    const temperature = deviceCapabilities("band-qc-01").temperature;
    expect(temperature.available).toBe(false);
    expect(temperature.reason).toMatch(/temperature_history/);
    expect(availableCapabilities("band-qc-01")).not.toContain("temperature");
    expect(availableCapabilities("band-qc-01")).toContain("live_heart_rate");
  });

  it("counts multi-packet blocks, and lists the unknown fields it relies on", () => {
    const caps = deviceCapabilities("band-qc-01");
    // since the vendor cross-check the HRV blocks are vendor-doc; its values stay unknown
    expect(caps.hrv_history.confidence).toBe("vendor-doc");
    expect(caps.hrv_history.unknownFields).toContain("hrv_history.values.values");
    expect(caps.steps_history.confidence).toBe("vendor-doc");
    expect(caps.steps_history.unknownFields).toContain("steps_history.slot.calories");
    expect(caps.battery.unknownFields).toEqual([]);
    expect(caps.temperature.unknownFields).toEqual([]);
  });

  it("reports the lowest confidence of what a capability relies on", () => {
    // blink (unknown) is not part of any capability; find_device's bytes match the vendor code
    expect(deviceCapabilities("band-qc-01").find_device.confidence).toBe("vendor-doc");
    // temperature has no bytes in the spec at all
    expect(deviceCapabilities("band-qc-01").temperature.confidence).toBe("unknown");
  });

  it("marks exactly what the hardware day (2026-12-11) verified", () => {
    const verifiedIds = (id: "band-qc-01" | "ring-qc-01") =>
      Object.entries(deviceCapabilities(id))
        .filter(([, cap]) => cap.confidence === "verified")
        .map(([name]) => name)
        .sort();
    expect(verifiedIds("band-qc-01")).toEqual(["battery", "firmware_version", "hardware_version", "sleep_history", "spo2_history"]);
    expect(verifiedIds("ring-qc-01")).toEqual([
      "firmware_version",
      "hardware_version",
      "sleep_history",
      "spo2_history",
      "temperature",
      "touch_control",
    ]);
    // live heart rate and set_time were not verified
    expect(deviceCapabilities("band-qc-01").live_heart_rate.confidence).not.toBe("verified");
    expect(deviceCapabilities("ring-qc-01").live_heart_rate.confidence).not.toBe("verified");
    expect(deviceCapabilities("band-qc-01").time_sync.confidence).not.toBe("verified");
  });
});

describe("typed device codec", () => {
  const codec = createDeviceCodec("band-qc-01");

  it("encodes by command name with typed fields", () => {
    const bytes = codec.encode("set_time", { year: 26, month: 12, day: 8, hour: 10, minute: 30, second: 45, language: "english" });
    expect(bytes).toHaveLength(16);
    expect(codec.decode(bytes, { direction: "request" }).fields.language).toBe("english");
  });

  it("rejects unknown commands and wrong field types at compile time", () => {
    // @ts-expect-error no such command in the spec
    expect(() => codec.encode("nope")).toThrow();
    // @ts-expect-error a bcd field takes a number
    expect(() => codec.encode("set_time", { year: "26" })).toThrow();
  });

  it("looks up characteristics by name and by UUID", () => {
    const write = codec.characteristic("uart.write");
    expect(write.role).toBe("write");
    expect(codec.characteristic(write.uuid.toUpperCase()).ref).toBe("uart.write");
    expect(codec.findCharacteristic("uart.nope")).toBeUndefined();
    expect(codec.writeCharacteristic(codec.defaultFraming).ref).toBe("uart.write");
    expect(codec.notifyCharacteristic(codec.defaultFraming).ref).toBe("uart.notify");
    expect(codec.characteristicOf("firmware_version").ref).toBe("device_information.firmware_revision");
  });

  it("picks direction and framing from the characteristic", () => {
    const request = codec.encode("battery");
    const answer = codec.encodeResponse("battery", { level: 64, charging: false });
    expect(codec.decode(request, { char: "uart.write" }).kind).toBe("request");
    const d = codec.decode(answer, { char: "uart.notify" });
    expect(d.kind).toBe("response");
    expect(d.fields).toEqual({ level: 64, charging: false });
  });

  it("decodes a read command", () => {
    const text = new TextEncoder().encode("V1");
    expect(codec.decodeRead("firmware_version", text).fields.version).toBe("V1");
  });
});
