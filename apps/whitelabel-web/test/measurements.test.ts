// Which measures the screen lists and what it sends to change one. The measures here are made up
// (the shapes of the SDK's `Measure`), so the tests need no device id.

import { MEASURE_KEYS, type Measure } from "@moq1/sdk";
import { describe, expect, it } from "vitest";
import { DEFAULT_BRAND, parseBrand, validateBrand } from "../src/brand";
import { DICTIONARIES } from "../src/i18n";
import { hasEstimates, listedMeasures, readState, supportOf, writeRequest } from "../src/measurements";

function measure(key: Measure["key"], extra: Partial<Measure> = {}): Measure {
  return {
    key,
    summary: key,
    kind: "continuous",
    commands: [],
    settings: { command: `${key}_settings`, enabledField: "enabled", onValue: "on", offValue: "off", intervalField: null, intervalChoices: null },
    supportFlag: null,
    tags: { estimate: false, medical: false, sensitive: false },
    defaultEnabledInApps: true,
    battery: "low",
    confidence: "community",
    verified: false,
    unknownFields: [],
    ...extra,
  } as Measure;
}

const setTime = { supports_menstruation: true, supports_temperature: false, feature_flags_1: ["supports_spo2"], feature_flags_4: [] };

describe("support flags", () => {
  it("reads a flags bit, a bool and a missing flag", () => {
    expect(supportOf("set_time.feature_flags_1.supports_spo2", setTime)).toBe(true);
    expect(supportOf("set_time.feature_flags_4.supports_hrv", setTime)).toBe(false);
    expect(supportOf("set_time.supports_temperature", setTime)).toBe(false);
    expect(supportOf("set_time.supports_menstruation", setTime)).toBe(true);
    expect(supportOf(null, setTime)).toBeNull();
    expect(supportOf("set_time.feature_flags_1.supports_spo2", undefined)).toBeNull();
    expect(supportOf("set_time.not_there", setTime)).toBeNull();
  });
});

describe("listedMeasures", () => {
  const spo2 = measure("spo2", { supportFlag: "set_time.feature_flags_1.supports_spo2", tags: { estimate: true, medical: false, sensitive: false } });
  const hrv = measure("hrv", { supportFlag: "set_time.feature_flags_4.supports_hrv" });
  const noFlag = measure("heart_rate");
  const bp = measure("blood_pressure", { settings: null, tags: { estimate: true, medical: true, sensitive: false } });
  const cycle = measure("menstruation", { tags: { estimate: false, medical: false, sensitive: true } });
  const steps = measure("steps", { kind: "history", settings: null });
  const lipids = measure("lipids", { settings: null, kind: "on_demand" });
  const all = [noFlag, spo2, hrv, bp, cycle, steps, lipids];
  const keys = (list: Measure[]) => list.map((m) => m.key);

  it("hides a measure whose support flag is false and keeps one with no flag", () => {
    expect(keys(listedMeasures(all, setTime, { medical: false }))).toEqual(["heart_rate", "spo2", "lipids"]);
  });

  it("hides medical and sensitive measures unless the brand enables them", () => {
    expect(keys(listedMeasures(all, setTime, { medical: false }))).not.toContain("blood_pressure");
    expect(keys(listedMeasures(all, setTime, { medical: false }))).not.toContain("menstruation");
    const shown = keys(listedMeasures(all, setTime, { medical: true }));
    expect(shown).toContain("blood_pressure");
    expect(shown).toContain("menstruation");
    expect(shown).toContain("lipids");
  });

  it("shows every measure with a flag when the device has not answered set_time", () => {
    expect(keys(listedMeasures([spo2, hrv], undefined, { medical: false }))).toEqual(["spo2", "hrv"]);
  });

  it("keeps a measure with no settings (shown as documented, not in the spec) but drops history logs", () => {
    const shown = listedMeasures(all, setTime, { medical: true });
    expect(shown.find((m) => m.key === "blood_pressure")?.settings).toBeNull();
    expect(keys(shown)).not.toContain("steps");
  });

  it("shows the estimate notice only when an estimate is listed", () => {
    expect(hasEstimates(listedMeasures(all, setTime, { medical: false }))).toBe(true);
    expect(hasEstimates([noFlag])).toBe(false);
  });
});

describe("settings requests", () => {
  const hr = measure("heart_rate", {
    settings: { command: "heart_rate_settings", enabledField: "enabled", onValue: "on", offValue: "off", intervalField: "interval", intervalChoices: [5, 10, 30, 60] },
  });
  const fields = ["action", "enabled", "interval"];

  it("reads the state, with the interval", () => {
    expect(readState(hr, { action: 1, enabled: "on", interval: 30 })).toEqual({ enabled: true, interval: 30 });
    expect(readState(hr, { enabled: "off", interval: 0 })).toEqual({ enabled: false, interval: 0 });
    expect(readState(hr, { enabled: "unused" }).enabled).toBeNull();
  });

  it("writes on and off with the spec's values and keeps the read interval", () => {
    expect(writeRequest(hr, { enabled: "off", interval: 30 }, fields, { enabled: true })).toEqual({ action: "write", enabled: "on", interval: 30 });
    expect(writeRequest(hr, { enabled: "on", interval: 30 }, fields, { enabled: false })).toEqual({ action: "write", enabled: "off", interval: 30 });
  });

  it("picks a listed interval, and the longest choice when the read one is not a choice", () => {
    expect(writeRequest(hr, { enabled: "on", interval: 30 }, fields, { enabled: true, interval: 10 }).interval).toBe(10);
    expect(writeRequest(hr, { enabled: "on", interval: 7 }, fields, { enabled: true }).interval).toBe(60);
    expect(writeRequest(hr, { enabled: "on", interval: 30 }, fields, { enabled: true, interval: 999 }).interval).toBe(60);
  });

  it("sends back the other fields the read carried and nothing the request lacks", () => {
    const cycle = measure("menstruation", {
      settings: { command: "menstruation_settings", enabledField: "enabled", onValue: true, offValue: false, intervalField: null, intervalChoices: null },
    });
    const out = writeRequest(cycle, { enabled: false, period_days: 5, extra_answer_only: 1 }, ["action", "enabled", "period_days"], { enabled: true });
    expect(out).toEqual({ period_days: 5, action: "write", enabled: true });
  });

  it("refuses a measure with no settings", () => {
    expect(() => writeRequest(measure("ecg", { settings: null }), {}, [], { enabled: true })).toThrow();
  });
});

describe("brand and strings", () => {
  it("medicalMeasures is off by default and only true turns it on", () => {
    expect(DEFAULT_BRAND.medicalMeasures).toBe(false);
    expect(parseBrand({ name: "x" }).medicalMeasures).toBe(false);
    expect(parseBrand({ name: "x", medicalMeasures: true }).medicalMeasures).toBe(true);
    expect(parseBrand({ name: "x", medicalMeasures: "yes" }).medicalMeasures).toBe(false);
    expect(validateBrand({ name: "x", medicalMeasures: true })).toEqual([]);
    expect(validateBrand({ name: "x", medicalMeasures: "yes" }).length).toBeGreaterThan(0);
  });

  it("every measure has a name and a line in every language, and the notice is the agreed text", () => {
    for (const [lang, dict] of Object.entries(DICTIONARIES)) {
      for (const key of MEASURE_KEYS) {
        expect((dict as Record<string, string>)[`measures.${key}.name`], `${lang} ${key} name`).toBeTruthy();
        expect((dict as Record<string, string>)[`measures.${key}.line`], `${lang} ${key} line`).toBeTruthy();
      }
    }
    expect(DICTIONARIES.en["measures.disclaimer"]).toMatch(/^these numbers are estimates from a consumer wearable's light sensor;/);
    expect(DICTIONARIES.fr["measures.tag.estimate"]).toBe("estimation, non médicale");
  });
});
