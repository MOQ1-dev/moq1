// Runs only through scripts/fake-device-check.mjs: the SDK data comes from a temp folder that
// holds a made-up second device. The app source is untouched.

import { DEVICE_IDS, DEVICES, PLATFORMS, deviceSpec } from "@moq1/sdk";
import { describe, expect, it } from "vitest";
import { capabilityMap, resolveDevice, targetOf } from "../src/device";
import { ALL_MODULES, gateModules } from "../src/modules";

const FAKE = "ring-test-01";
const REAL = "band-qc-01";
const brand = ALL_MODULES.map((m) => m.id);

function enabledFor(id: string): string[] {
  const resolution = resolveDevice("sim", { deviceId: id });
  const target = targetOf(resolution);
  if (!target) throw new Error(`no target for ${id}: ${JSON.stringify(resolution)}`);
  return gateModules(ALL_MODULES, brand, capabilityMap(target)).enabled.map((m) => m.id);
}

describe("a device that only exists in a generated folder", () => {
  it("is running against the override, not the repo's own generated data", () => {
    expect(process.env.MOQ1_SDK_GENERATED).toBeTruthy();
  });

  it("is in the registry", () => {
    expect(DEVICE_IDS).toContain(FAKE);
    expect(DEVICES[FAKE as keyof typeof DEVICES]?.category).toBe("ring");
    expect(deviceSpec(FAKE as never).id).toBe(FAKE);
    expect(PLATFORMS["qc-wireless" as keyof typeof PLATFORMS].devices).toContain(FAKE);
  });

  it("hides the sleep module for it and keeps live and workouts", () => {
    const enabled = enabledFor(FAKE);
    expect(enabled).not.toContain("sleep");
    expect(enabled).toEqual(expect.arrayContaining(["live", "workouts", "history"]));
  });

  it("explains why sleep is hidden", () => {
    const target = targetOf(resolveDevice("sim", { deviceId: FAKE }));
    const { hidden } = gateModules(ALL_MODULES, brand, capabilityMap(target as NonNullable<typeof target>));
    expect(hidden.find((m) => m.id === "sleep")?.reason).toMatch(/sleep_history/);
  });

  it("still gives sleep to the first device", () => {
    expect(enabledFor(REAL)).toContain("sleep");
  });

  it("identifies the made-up ring by name and asks the user when nothing matches", () => {
    const byName = resolveDevice("ble", { name: "TESTRING-1234", platform: "qc-wireless" });
    expect(byName).toMatchObject({ kind: "device", deviceId: FAKE, via: "identify" });
    const unknown = resolveDevice("ble", { name: "something else", platform: "qc-wireless" });
    expect(unknown).toMatchObject({ kind: "pick" });
    if (unknown.kind === "pick") expect(unknown.candidates).toEqual(expect.arrayContaining([FAKE, REAL]));
  });
});
