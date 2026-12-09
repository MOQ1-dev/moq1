import { describe, expect, it } from "vitest";
import {
  CAPABILITY_IDS,
  DEVICE_IDS,
  PLATFORMS,
  PLATFORM_SPECS,
  availableCapabilities,
  createDeviceCodec,
  deviceCapabilities,
  hasCapability,
  identifyDevice,
  platformOf,
  requestDeviceOptions,
  scanFilter,
} from "../src";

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
    expect(scan.optionalServices).toEqual(
      services.filter((s) => s.name !== "uart").map((s) => s.uuid),
    );
    const options = requestDeviceOptions("qc-wireless");
    expect(options.filters).toEqual([{ services: [...scan.services] }]);
    expect(options.optionalServices).toEqual([...scan.optionalServices]);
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
    // nothing in the spec is verified on a real band yet
    for (const cap of Object.values(deviceCapabilities("band-qc-01"))) {
      expect(cap.confidence).not.toBe("verified");
    }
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
