// The capability list's grouping and counts (pure functions) and its words.

import { CAPABILITIES, CAPABILITY_IDS, DEVICE_IDS, MEASURES, type Capability, type CapabilityId } from "@moq1/sdk";
import { describe, expect, it } from "vitest";
import { LANGS } from "../src/lang.ts";
import { capName, MATRIX_TABLES, xt } from "../src/matrix/i18n.ts";
import { countRows, groupRows, listCapabilities, MEASURE_OF, needsDisclaimer, specUrl, statusOf } from "../src/matrix/list.ts";

const cap = (over: Partial<Capability>): Capability => ({
  available: true,
  feature: "x",
  commands: [],
  notifications: [],
  confidence: "verified",
  unknownFields: [],
  ...over,
});

describe("status", () => {
  it("verified, to-check (any confidence below verified) and absent", () => {
    expect(statusOf(cap({}))).toBe("verified");
    for (const confidence of ["vendor-doc", "community", "unknown"] as const) {
      expect(statusOf(cap({ confidence }))).toBe("to-check");
    }
    expect(statusOf(cap({ available: false, confidence: "unknown" }))).toBe("absent");
    expect(statusOf(undefined)).toBe("absent");
  });
});

describe("listing", () => {
  for (const id of DEVICE_IDS) {
    it(`${id}: every catalogue id has one row, the three groups add up`, () => {
      const rows = listCapabilities(CAPABILITY_IDS, CAPABILITIES[id], MEASURES[id]);
      expect(rows.map((r) => r.id)).toEqual([...CAPABILITY_IDS]);
      const g = groupRows(rows);
      expect(g.verified.length + g.toCheck.length + g.absent.length).toBe(rows.length);
      expect(countRows(rows)).toEqual({ verified: g.verified.length, toCheck: g.toCheck.length, absent: g.absent.length });
      for (const r of g.verified) expect(CAPABILITIES[id][r.id].confidence).toBe("verified");
      for (const r of g.toCheck) {
        expect(r.confidence).not.toBe("verified");
        expect(r.confidence).not.toBeNull();
      }
      for (const r of g.absent) expect(CAPABILITIES[id][r.id].available).toBe(false);
    });
  }

  it("the band and the ring differ", () => {
    const band = listCapabilities(CAPABILITY_IDS, CAPABILITIES["band-qc-01"], MEASURES["band-qc-01"]);
    const ring = listCapabilities(CAPABILITY_IDS, CAPABILITIES["ring-qc-01"], MEASURES["ring-qc-01"]);
    expect(band.find((r) => r.id === "temperature")?.status).toBe("absent");
    expect(ring.find((r) => r.id === "temperature")?.status).not.toBe("absent");
    expect(countRows(band)).not.toEqual(countRows(ring));
  });

  it("a capability missing from the device entry counts as absent", () => {
    const rows = listCapabilities(["battery", "goals"], { battery: cap({}) }, []);
    expect(rows.map((r) => r.status)).toEqual(["verified", "absent"]);
  });

  it("estimate tags come from the measures catalogue, and the disclaimer follows them", () => {
    const rows = listCapabilities(CAPABILITY_IDS, CAPABILITIES["band-qc-01"], MEASURES["band-qc-01"]);
    const spo2 = MEASURES["band-qc-01"].find((m) => m.key === "spo2");
    expect(rows.find((r) => r.id === "live_spo2")?.estimate).toBe(spo2?.tags.estimate);
    expect(rows.find((r) => r.id === "battery")?.estimate).toBe(false);
    expect(rows.find((r) => r.id === "menstruation_settings")?.sensitive).toBe(true);
    expect(needsDisclaimer(rows)).toBe(rows.some((r) => r.status !== "absent" && r.estimate));
    expect(needsDisclaimer([])).toBe(false);
  });

  it("an absent capability never asks for the disclaimer", () => {
    const rows = listCapabilities(["live_spo2"], { live_spo2: cap({ available: false }) }, MEASURES["band-qc-01"]);
    expect(needsDisclaimer(rows)).toBe(false);
  });

  it("every measure mapping names a catalogue id", () => {
    for (const id of Object.keys(MEASURE_OF)) expect(CAPABILITY_IDS).toContain(id as CapabilityId);
  });
});

describe("spec link", () => {
  it("points at the device's protocol page", () => {
    expect(specUrl("band", "band-qc-01")).toBe("https://github.com/MOQ1-dev/moq1/blob/main/devices/band/band-qc-01/protocol.md");
  });
});

describe("words", () => {
  it("every language has every key, in lower case outside acronyms", () => {
    const keys = Object.keys(MATRIX_TABLES.en);
    for (const lang of LANGS) {
      expect(Object.keys(MATRIX_TABLES[lang])).toEqual(keys);
      for (const [k, v] of Object.entries(MATRIX_TABLES[lang])) {
        expect(v.trim(), `${lang}.${k}`).not.toBe("");
        const plain = v.replace(/\{\w+\}/g, "").replace(/\b(SpO2|HRV|HR|BLE|API|SDK|UI|MOQ1)\b/g, "");
        expect(plain, `${lang}.${k}`).toBe(plain.toLowerCase());
      }
    }
  });

  it("every catalogue id has a name in every language", () => {
    for (const lang of LANGS) {
      for (const id of CAPABILITY_IDS) {
        expect(Object.keys(MATRIX_TABLES[lang])).toContain(`cap_${id}`);
        expect(capName(lang, id)).toBe(MATRIX_TABLES[lang][`cap_${id}` as keyof typeof MATRIX_TABLES.en]);
      }
    }
  });

  it("fills the counts", () => {
    expect(xt("en", "summary", { verified: 4, toCheck: 18, absent: 3 })).toBe("4 checked · 18 to check · 3 not on this device");
  });
});
