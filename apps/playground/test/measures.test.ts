// The measurements panel's listing and filtering (pure functions), its requests, and its words.

import { DEVICE_IDS, MEASURE_KEYS, SETTINGS_MISSING_TEXT, measuresFor, type DeviceId, type Measure } from "@moq1/sdk";
import { describe, expect, it } from "vitest";
import {
  intervalOptions,
  isGuarded,
  isSupported,
  listMeasures,
  needsDisclaimer,
  readRequest,
  readState,
  writeRequest,
} from "../src/measures/list.ts";
import { MEASURES_TABLES, measureName, mt } from "../src/measures/i18n.ts";

const keys = (list: readonly Measure[]) => list.map((m) => m.key);
const get = (id: DeviceId, key: string) => measuresFor(id).find((m) => m.key === key) as Measure;

// what the twin's set_time answer says for the plain band: the flags of the spec, as the codec decodes them
const BAND_FLAGS = {
  supports_temperature: false,
  supports_menstruation: false,
  feature_flags_1: ["supports_spo2"],
  feature_flags_3: ["supports_manual_heart_rate"],
  feature_flags_4: ["supports_hrv", "supports_stress"],
};

describe("listing", () => {
  it("every device of the registry lists its measures, in catalogue order", () => {
    for (const id of DEVICE_IDS) {
      const list = measuresFor(id);
      expect(list.length, id).toBeGreaterThan(0);
      const order = list.map((m) => MEASURE_KEYS.indexOf(m.key));
      expect([...order].sort((a, b) => a - b), id).toEqual(order);
    }
  });

  it("with no answer yet nothing is hidden", () => {
    const all = measuresFor("band-qc-01");
    const listing = listMeasures(all, null);
    expect(listing.hidden).toEqual([]);
    expect(listing.main.length + listing.medical.length).toBe(all.length);
  });

  it("the band: the four automatic measures are rows with settings, the rest is not a plain row", () => {
    const listing = listMeasures(measuresFor("band-qc-01"), BAND_FLAGS);
    expect(keys(listing.main)).toEqual(expect.arrayContaining(["heart_rate", "spo2", "hrv", "stress"]));
    for (const key of ["heart_rate", "spo2", "hrv", "stress"]) {
      expect(get("band-qc-01", key).settings, key).not.toBeNull();
    }
    for (const m of listing.main) expect(isGuarded(m), m.key).toBe(false);
  });

  it("medical and sensitive measures go in their own section, never in the main list", () => {
    for (const id of DEVICE_IDS) {
      const listing = listMeasures(measuresFor(id), null);
      for (const m of listing.main) {
        expect(m.tags.medical || m.tags.sensitive, `${id}.${m.key}`).toBe(false);
      }
      for (const m of listing.medical) {
        expect(m.tags.medical || m.tags.sensitive, `${id}.${m.key}`).toBe(true);
      }
    }
  });

  it("a measure whose support flag says false is hidden; a missing flag in the answer hides nothing", () => {
    const ring = measuresFor("ring-qc-01");
    const off = listMeasures(ring, { ...BAND_FLAGS, feature_flags_4: ["supports_hrv"] });
    expect(keys(off.hidden)).toContain("stress");
    expect(keys(off.main)).not.toContain("stress");
    const noFlagsField = listMeasures(ring, { supports_temperature: true });
    expect(keys(noFlagsField.hidden)).not.toContain("stress");
  });

  it("a bool flag (set_time.supports_temperature) hides the measure when false and shows it when true", () => {
    const temp = get("ring-qc-01", "temperature");
    expect(temp.supportFlag).toBe("set_time.supports_temperature");
    expect(isSupported(temp, { supports_temperature: false })).toBe(false);
    expect(isSupported(temp, { supports_temperature: true })).toBe(true);
  });

  it("a measure without a flag in the spec is always shown", () => {
    const steps = get("band-qc-01", "steps");
    expect(steps.supportFlag).toBeNull();
    expect(isSupported(steps, BAND_FLAGS)).toBe(true);
  });

  it("the disclaimer is needed when a drawn row is an estimate, and not otherwise", () => {
    const band = measuresFor("band-qc-01");
    expect(needsDisclaimer(listMeasures(band, BAND_FLAGS))).toBe(true);
    const plain = band.filter((m) => !m.tags.estimate);
    expect(needsDisclaimer(listMeasures(plain, BAND_FLAGS))).toBe(false);
    expect(needsDisclaimer({ main: [], medical: [] })).toBe(false);
  });
});

describe("requests", () => {
  const stress = get("ring-qc-01", "stress").settings!;
  const hr = get("ring-qc-01", "heart_rate").settings!;

  it("a read asks for the action only", () => {
    expect(readRequest()).toEqual({ action: "read" });
  });

  it("a write carries the spec's on and off values", () => {
    expect(writeRequest(stress, false, null)).toEqual({ action: "write", [stress.enabledField]: stress.offValue });
    expect(writeRequest(stress, true, null)).toEqual({ action: "write", [stress.enabledField]: stress.onValue });
  });

  it("a write of a setting with an interval carries one: the chosen, else the first choice", () => {
    expect(hr.intervalField).not.toBeNull();
    const field = hr.intervalField as string;
    expect(writeRequest(hr, true, 30)[field]).toBe(30);
    expect(writeRequest(hr, true, null)[field]).toBe(hr.intervalChoices?.[0]);
  });

  it("an answer maps to a switch and an interval", () => {
    expect(readState(stress, { action: 1, [stress.enabledField]: stress.onValue })).toEqual({ on: true, interval: null });
    expect(readState(stress, { [stress.enabledField]: stress.offValue })).toEqual({ on: false, interval: null });
    expect(readState(stress, {})).toBeNull();
    expect(readState(hr, { [hr.enabledField]: hr.onValue, [hr.intervalField as string]: 30 })).toEqual({ on: true, interval: 30 });
  });

  it("the interval list adds the unit's own value when the spec's choices lack it", () => {
    const choices = [...(hr.intervalChoices ?? [])];
    expect(intervalOptions(hr, null)).toEqual(choices);
    expect(intervalOptions(hr, 7)).toEqual([...choices, 7].sort((a, b) => a - b));
    expect(intervalOptions(hr, choices[0] as number)).toEqual(choices);
  });
});

describe("words", () => {
  it("four languages, every key, lowercase", () => {
    const keysEn = Object.keys(MEASURES_TABLES.en).sort();
    for (const [lang, table] of Object.entries(MEASURES_TABLES)) {
      expect(Object.keys(table).sort(), lang).toEqual(keysEn);
      for (const [k, text] of Object.entries(table)) {
        if (k === "docsLink") continue; // a file path
        expect(text.trim(), `${lang}.${k}`).not.toBe("");
        expect(text, `${lang}.${k}`).not.toMatch(/[A-Z]/);
      }
    }
  });

  it("the disclaimer is word for word what was approved, in four languages", () => {
    expect(MEASURES_TABLES.en.disclaimer).toBe(
      "these numbers are estimates from a consumer wearable's light sensor; they are not a medical device and must not be used to diagnose or treat anything; builders who show them are responsible for the claims they make in their market.",
    );
    expect(MEASURES_TABLES.pt.disclaimer).toBe(
      "estes números são estimativas do sensor de luz de um wearable de consumo; não são um dispositivo médico e não devem ser usados para diagnosticar ou tratar nada; quem mostra esses números é responsável pelas afirmações que faz no seu mercado.",
    );
    expect(MEASURES_TABLES.es.disclaimer).toBe(
      "estas cifras son estimaciones del sensor de luz de un wearable de consumo; no son un dispositivo médico y no deben usarse para diagnosticar ni tratar nada; quien las muestre es responsable de lo que afirme en su mercado.",
    );
    expect(MEASURES_TABLES.fr.disclaimer).toBe(
      "ces chiffres sont des estimations du capteur optique d’un objet connecté grand public ; ce n’est pas un dispositif médical et ils ne doivent servir ni à diagnostiquer ni à traiter quoi que ce soit ; les créateurs qui les affichent sont responsables de ce qu’ils affirment sur leur marché.",
    );
  });

  it("the tags and the verified chip, in four languages", () => {
    expect(["en", "pt", "es", "fr"].map((l) => MEASURES_TABLES[l as "en"].tagEstimate)).toEqual([
      "estimate, not medical",
      "estimativa, não médica",
      "estimación, no médica",
      "estimation, non médicale",
    ]);
    expect(["en", "pt", "es", "fr"].map((l) => MEASURES_TABLES[l as "en"].verified)).toEqual(["verified", "verificado", "verificado", "vérifié"]);
    expect(["en", "pt", "es", "fr"].map((l) => MEASURES_TABLES[l as "en"].unverified)).toEqual([
      "unverified",
      "não verificado",
      "no verificado",
      "non vérifié",
    ]);
  });

  it("the english line for a measure without settings is the SDK's", () => {
    expect(MEASURES_TABLES.en.missing).toBe(SETTINGS_MISSING_TEXT);
  });

  it("the french table has no straight apostrophe", () => {
    for (const [k, text] of Object.entries(MEASURES_TABLES.fr)) expect(text, k).not.toContain("'");
  });

  it("the collapsed section's heading, in english", () => {
    expect(mt("en", "medicalHeading")).toBe("medical-grade estimates · off by default · builders switch them on");
  });

  it("a measure has a name in every language; a key with no entry reads as words", () => {
    for (const key of ["heart_rate", "spo2", "hrv", "stress", "temperature"]) {
      for (const lang of ["en", "pt", "es", "fr"] as const) expect(measureName(lang, key), `${lang}.${key}`).not.toBe("");
    }
    expect(measureName("en", "some_new_measure")).toBe("some new measure");
  });
});
