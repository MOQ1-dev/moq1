import { describe, expect, it } from "vitest";
import { DEVICES, PLATFORM_IDS, PLATFORMS, scanFilter, type DeviceId } from "@moq1/sdk";
import { defaultCandidate, resolveDevice } from "../src/device";
import { mergedRequestOptions } from "../src/transport";

// Every value comes from the SDK's scan data: no UUID, byte or device id is written in the app's tests.
const platform = PLATFORM_IDS[0]!;
const scan = scanFilter(platform);
const key = (filter: unknown) => JSON.stringify(filter, (_k, v: unknown) => (v instanceof Uint8Array ? [...v] : v));
const ofCategory = (category: string): DeviceId[] =>
  PLATFORMS[platform].devices.filter((id) => DEVICES[id].category === category);

describe("the chooser options (what real units advertise)", () => {
  const options = mergedRequestOptions();

  it("asks for the platform service, the manufacturer data and each 16-bit category service", () => {
    expect(scan.manufacturerData.length).toBeGreaterThan(0);
    expect(scan.categoryServices.length).toBeGreaterThan(1);
    expect(options.filters).toContainEqual({ services: [...scan.services] });
    for (const m of scan.manufacturerData) {
      expect(options.filters).toContainEqual({
        manufacturerData: [{ companyIdentifier: m.companyIdentifier, dataPrefix: Uint8Array.from(m.dataPrefix) }],
      });
    }
    for (const c of scan.categoryServices) expect(options.filters).toContainEqual({ services: [c.uuid] });
  });

  it("has no repeated filter, and every filter is a services or a manufacturerData filter", () => {
    const keys = options.filters.map(key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const f of options.filters) expect("services" in f || "manufacturerData" in f).toBe(true);
  });

  it("declares the platform's services as optional, once each", () => {
    expect(scan.optionalServices.length).toBeGreaterThan(1);
    for (const uuid of scan.optionalServices) expect(options.optionalServices).toContain(uuid);
    expect(new Set(options.optionalServices).size).toBe(options.optionalServices.length);
  });
});

describe("the 'which device is this?' step", () => {
  it("with no advertisement, offers the platform's devices and prefers nothing", () => {
    const r = resolveDevice("ble", { name: "x", platform });
    expect(r).toMatchObject({ kind: "pick", platform });
    expect(r.kind === "pick" && r.preferred).toBeFalsy();
  });

  it.each(["band", "ring"])("a %s advertisement preselects a device of that category, and still asks", (category) => {
    const expected = ofCategory(category)[0];
    expect(expected).toBeDefined();
    const r = resolveDevice("ble", { name: "x", platform, category });
    if (r.kind !== "pick") throw new Error("expected the pick step");
    expect(r.preferred).toBe(expected);
    expect(defaultCandidate(r.candidates, r.preferred ?? "brand-device")).toBe(expected);
  });

  it("a ring advertisement wins over the brand's band device", () => {
    const [band] = ofCategory("band");
    const [ring] = ofCategory("ring");
    const r = resolveDevice("ble", { name: "x", platform, category: "ring" });
    if (r.kind !== "pick") throw new Error("expected the pick step");
    expect(defaultCandidate(r.candidates, r.preferred ?? band)).toBe(ring);
    // and with no advertisement the brand device stays the start
    const plain = resolveDevice("ble", { name: "x", platform });
    if (plain.kind !== "pick") throw new Error("expected the pick step");
    expect(defaultCandidate(plain.candidates, plain.preferred ?? band)).toBe(band);
  });

  it("keeps the brand device when it already has the advertised category, else the first device of it", () => {
    const [firstRing] = ofCategory("ring");
    const [band] = ofCategory("band");
    expect(resolveDevice("ble", { name: "x", platform, category: "ring" }, firstRing)).toMatchObject({ preferred: firstRing });
    const r = resolveDevice("ble", { name: "x", platform, category: "ring" }, band);
    expect(r).toMatchObject({ preferred: firstRing });
    if (r.kind !== "pick") throw new Error("expected the pick step");
    expect(r.candidates).toContain(band); // the brand device is still a candidate
  });

  it("an unknown category changes nothing", () => {
    const r = resolveDevice("ble", { name: "x", platform, category: "toaster" });
    expect(r).toMatchObject({ kind: "pick" });
    expect(r.kind === "pick" && r.preferred).toBeFalsy();
  });
});
