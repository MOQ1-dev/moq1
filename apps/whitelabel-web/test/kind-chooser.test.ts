// The chooser of a brand made for one device lists only that kind; a device this site was allowed before
// is found again for "reconnect to ..."; the device-information texts show only a version number; and
// the fix for a device an operating system holds is worded per kind. Every value comes from the SDK's
// scan data and the stand name map: no UUID, byte or device id is written in these tests.

import { DEVICES, PLATFORMS, STAND_NAMES, scanFilter, type DeviceId } from "@moq1/sdk";
import { describe, expect, it } from "vitest";
import { computeBanners } from "../src/banners";
import { DICTIONARIES } from "../src/i18n";
import { WebBluetoothTransport, brandKind, createTransport, findKnownDevice, kindRequestOptions, standKind } from "../src/transport";
import { versionOf } from "../src/versions";

const platform = Object.keys(PLATFORMS)[0] as keyof typeof PLATFORMS;
const scan = scanFilter(platform);
const devicesOf = (category: string): DeviceId[] => PLATFORMS[platform].devices.filter((id) => DEVICES[id].category === category);
const standOf = (category: string) => STAND_NAMES.find((d) => d.suffix !== "" && d.category === category)!;

describe("the chooser of a brand made for one device", () => {
  for (const category of scan.categoryServices.map((c) => c.category)) {
    it(`${category}: ONE filter with its 16-bit service and the manufacturer data, plus the optional services`, () => {
      const id = devicesOf(category)[0]!;
      const options = kindRequestOptions(id);
      expect(options).not.toBeNull();
      const service = scan.categoryServices.find((c) => c.category === category)!;
      expect(options!.filters).toEqual([
        {
          services: [service.uuid],
          manufacturerData: scan.manufacturerData.map((m) => ({ companyIdentifier: m.companyIdentifier, dataPrefix: Uint8Array.from(m.dataPrefix) })),
        },
      ]);
      expect(options!.optionalServices).toEqual([...scan.optionalServices]);
      expect(JSON.stringify(options)).not.toMatch(/namePrefix/);
    });
  }

  it("the filters of the two kinds differ in the service only", () => {
    const [a, b] = scan.categoryServices.map((c) => kindRequestOptions(devicesOf(c.category)[0])!.filters[0] as { services: string[] });
    expect(a!.services).not.toEqual(b!.services);
  });

  it("a brand with no device, or one the registry does not know, keeps today's filters (null here)", () => {
    expect(kindRequestOptions(undefined)).toBeNull();
    expect(kindRequestOptions("no-such-device")).toBeNull();
    expect(brandKind(undefined)).toBeNull();
    expect(brandKind(devicesOf("band")[0])).toBe("band");
  });

  it("createTransport hands the real transport the brand's options", () => {
    const real = createTransport("ble", undefined, { search: "", build: undefined }, { brandDevice: devicesOf("ring")[0] });
    expect(real).toBeInstanceOf(WebBluetoothTransport);
    const any = createTransport("ble", undefined, { search: "", build: undefined });
    expect(any).toBeInstanceOf(WebBluetoothTransport);
  });
});

describe("a device this site was allowed before", () => {
  const device = (name: string, gatt = true) => ({ name, ...(gatt ? { gatt: { connected: false } } : {}) }) as never;
  const bluetooth = (list: unknown[]) => ({ requestDevice: async () => ({}), getDevices: async () => list }) as never;

  it("is found by the brand's kind through the stand name map", async () => {
    const band = standOf("band");
    const ring = standOf("ring");
    const list = [device(`XX_${ring.suffix}`), device(`XX_${band.suffix}`)];
    expect(standKind(`XX_${band.suffix}`)).toBe("band");
    expect((await findKnownDevice(bluetooth(list), devicesOf("band")[0]))?.name).toBe(`XX_${band.suffix}`);
    expect((await findKnownDevice(bluetooth(list), devicesOf("ring")[0]))?.name).toBe(`XX_${ring.suffix}`);
    // a brand with no device takes the first one this site knows
    expect(await findKnownDevice(bluetooth(list), undefined)).not.toBeNull();
  });

  it("is not offered when nothing fits, when it has no GATT server, or when getDevices is absent or fails", async () => {
    const ring = standOf("ring");
    expect(await findKnownDevice(bluetooth([device(`XX_${ring.suffix}`)]), devicesOf("band")[0])).toBeNull();
    expect(await findKnownDevice(bluetooth([device(`XX_${ring.suffix}`, false)]), devicesOf("ring")[0])).toBeNull();
    expect(await findKnownDevice(bluetooth([]), devicesOf("ring")[0])).toBeNull();
    expect(await findKnownDevice({ requestDevice: async () => ({}) } as never, devicesOf("ring")[0])).toBeNull();
    expect(await findKnownDevice(undefined, devicesOf("ring")[0])).toBeNull();
    const failing = { getDevices: async () => Promise.reject(new Error("x")) } as never;
    expect(await findKnownDevice(failing, devicesOf("ring")[0])).toBeNull();
  });
});

describe("version texts", () => {
  it("only the version number is kept", () => {
    expect(versionOf("XX99_V2.00.37_240101")).toBe("2.00.37");
    expect(versionOf("XX1.2_V2.00.37")).toBe("2.00.37");
    expect(versionOf("XX1.2_V2.00.37")).not.toContain("1.2");
    // a dotted number with no "v" marker is no version: it may be part of the model code
    expect(versionOf("XX1.2_3.4")).toBeNull();
    expect(versionOf("twin-fw-0.1.0")).toBeNull();
    expect(versionOf("XX99_240101")).toBeNull();
    expect(versionOf("")).toBeNull();
    expect(versionOf(undefined)).toBeNull();
  });
});

describe("the fix for a device an operating system holds, in four languages", () => {
  const fb = { reason: "cancelled" as const };

  it("is a banner only after a closed or empty chooser, or a failed reconnect, worded for the kind", () => {
    const hint = (mouseHint?: string, withFallback = true) =>
      computeBanners({ ...(withFallback ? { fallback: fb } : {}), ...(mouseHint ? { mouseHint } : {}) }).find((b) => b.id === "real-mouse");
    expect(hint("band")?.text).toBe(DICTIONARIES.en["real.mouse.band"]);
    expect(hint("ring")?.text).toBe(DICTIONARIES.en["real.mouse.ring"]);
    expect(hint("device")?.text).toBe(DICTIONARIES.en["real.mouse.device"]);
    expect(hint(undefined)).toBeUndefined();
    expect(hint("band", false)).toBeUndefined();
  });

  it("every language has the three wordings and the reconnect line, all different from the English", () => {
    for (const [code, dict] of Object.entries(DICTIONARIES)) {
      for (const key of ["real.mouse.band", "real.mouse.ring", "real.mouse.device", "real.reconnect", "real.reconnect.note", "about.readFromDevice"] as const) {
        expect(dict[key].trim(), `${code}.${key}`).not.toBe("");
        if (code !== "en") expect(dict[key], `${code}.${key}`).not.toBe(DICTIONARIES.en[key]);
      }
      expect(dict["real.mouse.band"]).not.toBe(dict["real.mouse.ring"]);
      expect(dict["real.reconnect"]).toContain("{name}");
    }
  });
});
