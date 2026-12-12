import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CAPABILITY_IDS, DEVICE_IDS, PLATFORM_IDS, type CapabilityId } from "@moq1/sdk";
import { describe, expect, it } from "vitest";
import { capabilityMap, describeTarget, resolveDevice, targetOf } from "../src/device";
import { ALL_MODULES, gateModules } from "../src/modules";
import type { CapabilityView } from "../src/device";

const ALL_FEATURES = ALL_MODULES.map((m) => m.id);
const device = DEVICE_IDS[0] as (typeof DEVICE_IDS)[number];
const platform = PLATFORM_IDS[0] as (typeof PLATFORM_IDS)[number];

function caps(unavailable: CapabilityId[] = []): Record<CapabilityId, CapabilityView> {
  const out = {} as Record<CapabilityId, CapabilityView>;
  for (const id of CAPABILITY_IDS) {
    out[id] = unavailable.includes(id)
      ? { available: false, confidence: "unknown", commands: [], notifications: [], reason: "no such command" }
      : { available: true, confidence: "community", commands: [], notifications: [] };
  }
  return out;
}

describe("module gating", () => {
  it("registers every feature module with the ids the brand uses", () => {
    // today is the first screen
    expect(ALL_FEATURES).toEqual(["today", "live", "workouts", "sleep", "history", "integrations"]);
    for (const m of ALL_MODULES) expect(typeof m.mount).toBe("function");
  });

  it("enables a module only when the brand lists it and the device has every capability", () => {
    const { enabled, hidden } = gateModules(ALL_MODULES, ["live", "sleep"], caps(["sleep_history"]));
    expect(enabled.map((m) => m.id)).toEqual(["live"]);
    const byId = Object.fromEntries(hidden.map((h) => [h.id, h.reason]));
    expect(byId.sleep).toMatch(/not on this device.*sleep_history: no such command/);
    expect(byId.workouts).toMatch(/not in this brand/);
  });

  it("shows the enabled modules in the order of the brand's features, first occurrence wins", () => {
    const order = ["history", "live", "sleep", "history", "workouts"];
    const { enabled } = gateModules(ALL_MODULES, order, caps());
    expect(enabled.map((m) => m.id)).toEqual(["history", "live", "sleep", "workouts"]);
  });

  it("keeps the registry order for the default feature list", () => {
    const { enabled } = gateModules(ALL_MODULES, ALL_FEATURES, caps());
    expect(enabled.map((m) => m.id)).toEqual(ALL_FEATURES);
  });

  it("hides modules whose capability is missing but keeps ones that need none", () => {
    const everything = caps(CAPABILITY_IDS.slice());
    const { enabled } = gateModules(ALL_MODULES, ALL_FEATURES, everything);
    // today needs no capability of its own: it draws what the device can feed
    expect(enabled.map((m) => m.id)).toEqual(["today", "history", "integrations"]);
  });

  it("enables everything on the registry's first device with a full brand, except what it lacks", () => {
    const target = targetOf(resolveDevice("sim", { deviceId: device }));
    expect(target).toEqual({ deviceId: device, platform: expect.any(String) });
    const { enabled } = gateModules(ALL_MODULES, ALL_FEATURES, capabilityMap(target as NonNullable<typeof target>));
    expect(enabled.map((m) => m.id)).toEqual(expect.arrayContaining(["live", "workouts", "history"]));
  });
});

describe("accent colour", () => {
  it("the workout start button uses the brand's accent with its on-accent text", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const css = readFileSync(path.join(here, "../src/style.css"), "utf8");
    const rule = /button\.primary\.accent\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
    expect(rule).toContain("background: var(--moq-color-accent)");
    expect(rule).toContain("color: var(--moq-color-on-accent)");
    const source = readFileSync(path.join(here, "../src/modules/workouts/index.ts"), "utf8");
    expect(source).toMatch(/class: "primary accent", "data-testid": "workout-start"/);
  });
});

describe("device resolution", () => {
  it("simulated: the device the twin runs", () => {
    expect(resolveDevice("sim", { deviceId: device })).toMatchObject({ kind: "device", deviceId: device, via: "twin" });
  });

  it("simulated: a twin device this build does not know falls back to platform level", () => {
    const r = resolveDevice("sim", { deviceId: "not-in-sdk" });
    expect(r).toMatchObject({ kind: "platform", platform });
    expect(describeTarget(targetOf(r) as NonNullable<ReturnType<typeof targetOf>>)).toBe(`unknown device on ${platform}`);
  });

  it("real: the platform's only device is used when nothing identifies it", () => {
    const r = resolveDevice("ble", { name: "whatever", platform });
    if (r.kind === "device") expect(r.via).toMatch(/identify|sole-device/);
    else expect(r.kind).toBe("pick"); // a registry with several devices on the platform
  });

  it("platform-level capabilities: the commands the platform spec has", () => {
    const view = capabilityMap({ platform });
    expect(view.live_heart_rate.available).toBe(true);
    expect(view.live_heart_rate.confidence).toBe("unknown");
    expect(view.temperature.available).toBe(false);
    expect(view.temperature.reason).toMatch(/platform spec has no/);
  });
});
