import { CAPABILITY_IDS, type CapabilityId } from "@moq1/sdk";
import { afterEach, describe, expect, it } from "vitest";
import type { CapabilityView } from "../src/device";
import { LANGS, setLang, translate } from "../src/i18n";
import { cardNote, reasonText, scoreRings, scoresState, whenText } from "../src/today/card-views";
import { TodayData } from "../src/today/model";

const caps = (missing: CapabilityId[] = []): Record<CapabilityId, CapabilityView> => {
  const out = {} as Record<CapabilityId, CapabilityView>;
  for (const id of CAPABILITY_IDS) {
    out[id] = missing.includes(id)
      ? { available: false, confidence: "unknown", commands: [], notifications: [], reason: "x" }
      : { available: true, confidence: "community", commands: [], notifications: [] };
  }
  return out;
};

const profile = { age: null, sex: null, hr_max: 190, resting_hr: null, sleep_need_min: 480 };

afterEach(() => setLang("en", { persist: false }));

describe("the three rings", () => {
  it("say the device cannot give them when it has no sleep or heart-rate log", () => {
    const data = new TodayData();
    const props = scoreRings({ data, capabilities: caps(["sleep_history"]) }, profile);
    expect(scoresState({ data, capabilities: caps(["sleep_history"]) })).toBe("unavailable");
    expect(props.rings.map((r) => [r.key, r.value, r.tier])).toEqual([
      ["recovery", null, null],
      ["effort", null, null],
      ["rest", null, null],
    ]);
    expect(props.rings[0]?.reason).toBe(translate("en", "today.scores.unavailable"));
  });

  it("wait for the reading, with no number made up", () => {
    const data = new TodayData();
    const props = scoreRings({ data, capabilities: caps() }, profile);
    expect(scoresState({ data, capabilities: caps() })).toBe("waiting");
    for (const ring of props.rings) {
      expect(ring.value).toBeNull();
      expect(ring.reason).toBe(translate("en", "today.scores.waiting"));
    }
  });

  it("are 'not possible' with the reason once everything was read and there is nothing to go on", () => {
    const data = new TodayData();
    for (const key of ["sleep", "heart", "hrv"] as const) data.status[key] = { state: "empty" };
    const props = scoreRings({ data, capabilities: caps() }, profile);
    expect(scoresState({ data, capabilities: caps() })).toBe("ready");
    const rest = props.rings.find((r) => r.key === "rest");
    expect(rest?.value).toBeNull();
    expect(rest?.reason).toBe(translate("en", "today.reason.no_sleep"));
    // the estimate note is the SDK's own words
    expect(props.note).toBe("estimate, not medical");
  });

  it("carry a number, a tier and the SDK's words for them when there is a night to go on", () => {
    const data = new TodayData();
    for (const key of ["sleep", "heart", "hrv"] as const) data.status[key] = { state: "ready" };
    data.nights = [{ daysAgo: 1, startMin: 1380, endMin: 420, stages: [{ stage: "deep", minutes: 90 }, { stage: "light", minutes: 300 }, { stage: "rem", minutes: 60 }, { stage: "awake", minutes: 10 }] }];
    const props = scoreRings({ data, capabilities: caps() }, profile);
    const rest = props.rings.find((r) => r.key === "rest");
    expect(rest?.value).toBeGreaterThan(0);
    expect(rest?.tier).toBe("calibrating");
    expect(rest?.tierText).toBe("calibrating");
    // the night is yesterday's: the rings say which day they are for
    expect(props.note).toBe("estimate, not medical · for yesterday");
  });

  it("use the user's language for the names, the tiers and the reasons", () => {
    const data = new TodayData();
    for (const key of ["sleep", "heart", "hrv"] as const) data.status[key] = { state: "empty" };
    setLang("pt", { persist: false });
    const props = scoreRings({ data, capabilities: caps() }, profile);
    expect(props.rings.map((r) => r.name)).toEqual(["recuperação", "esforço", "descanso"]);
    expect(props.note).toBe("estimativa, não é medida médica");
    expect(props.rings.find((r) => r.key === "rest")?.reason).toBe("nenhuma noite de sono lida ainda");
  });
});

describe("the words about a score that is not possible", () => {
  it("every reason the SDK can give has words of its own in every language", () => {
    for (const code of ["no_sleep", "no_hrv", "no_baseline", "no_heart_rate", "no_age", "no_resting_hr", "no_heart_rate_reserve"]) {
      for (const lang of LANGS) {
        setLang(lang, { persist: false });
        expect(reasonText(code), `${lang} ${code}`).not.toBe(translate(lang, "today.reason.other"));
      }
    }
  });

  it("a reason the app does not know gets the general one", () => {
    expect(reasonText("something_new")).toBe(translate("en", "today.reason.other"));
    expect(reasonText(null)).toBe(translate("en", "today.reason.other"));
    expect(reasonText("toString")).toBe(translate("en", "today.reason.other"));
  });

  it("days are named as yesterday or n days ago", () => {
    expect(whenText(1)).toBe("yesterday");
    expect(whenText(4)).toBe("4 days ago");
  });
});

describe("what a card says about the reading", () => {
  const env = (data: TodayData, real = false) => ({ data, real });

  it("a failed read is shown on its card, in words", () => {
    const data = new TodayData();
    data.status.steps = { state: "error", error: "no answer" };
    expect(cardNote("activity", env(data))).toBe("could not read: no answer");
    expect(cardNote("sleep", env(data))).not.toBe("could not read: no answer");
  });

  it("says it is reading on the twin and 'not read yet' on a real device", () => {
    const data = new TodayData();
    expect(cardNote("activity", env(data))).toBe("reading the last days from the device...");
    expect(cardNote("activity", env(data, true))).toBe("not read yet.");
  });

  it("says the device has nothing when it was read and was empty; says nothing when it has data", () => {
    const data = new TodayData();
    data.status.steps = { state: "empty" };
    expect(cardNote("activity", env(data))).toBe("the device has no data for these days.");
    data.status.steps = { state: "ready" };
    expect(cardNote("activity", env(data))).toBeNull();
  });

  it("workouts come from the app's own history: no reading to wait for", () => {
    expect(cardNote("workouts", env(new TodayData(), true))).toBeNull();
  });

  it("the heart card waits for both its logs", () => {
    const data = new TodayData();
    data.status.heart = { state: "ready" };
    expect(cardNote("heart", env(data, true))).toBe("not read yet.");
    data.status.hrv = { state: "ready" };
    expect(cardNote("heart", env(data, true))).toBeNull();
  });
});
