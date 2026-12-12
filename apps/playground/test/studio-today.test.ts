import { DeviceState, naiveMs } from "@moq1/twin";
import { describe, expect, it } from "vitest";
import { STUDIO_TABLES } from "../src/studio/i18n.ts";
import {
  daysFromState,
  nightHrv,
  profileFromState,
  restingHr,
  restingHrSeries,
  sleepInput,
  sleepSeries,
  stepSeries,
  scoresUpTo,
  todayScores,
} from "../src/studio/today.ts";

// A fixed wall clock, so the seeded history is the same on every run (the twin's rng draws depend
// on the time of day of "now"). The reference values below come from the python twin run with the
// same seed (1) and the same clock, through the code `moq1 scores` uses:
//   state = DeviceState.seeded(seed=1, host_now=lambda: datetime(2026, 3, 14, H))
//   daily_scores(days_from_state(state), profile_from_state(state), last day)
// (`moq1 scores --json` itself reads the wall clock, so its numbers move with the time of day; with
// the clock fixed it is this same code path.)
function seeded(hour: number): DeviceState {
  return DeviceState.seeded(1, 7, () => naiveMs(2026, 3, 14, hour));
}

describe("the today header's inputs mirror twin/analytics/from_history.py", () => {
  it("night HRV is the mean of the non-zero values before 07:00 (30-minute slots, 14 of them)", () => {
    const values = [40, 0, 50, ...new Array<number>(11).fill(0), 999, 999];
    expect(nightHrv(values)).toBe(45);
    expect(nightHrv(new Array<number>(48).fill(0))).toBeNull();
    expect(nightHrv([])).toBeNull();
  });

  it("resting HR is the mean of the 3 lowest non-zero values before 07:00 (5-minute slots, 84 of them)", () => {
    const values = new Array<number>(288).fill(0);
    [60, 52, 0, 58, 54, 70].forEach((v, i) => (values[i] = v));
    values[200] = 30; // after 07:00: not part of the night
    expect(restingHr(values)).toBeCloseTo((52 + 54 + 58) / 3, 10);
    expect(restingHr([0, 0])).toBeNull();
    expect(restingHr([61, 59])).toBe(60); // fewer than three values: the mean of what there is
  });

  it("sleep sums the stage minutes, ignores unknown stages and is null with no asleep minutes", () => {
    expect(
      sleepInput([
        ["light", 20],
        ["deep", 30],
        ["light", 10],
        ["awake", 5],
        ["rem", 15],
        ["other", 99],
      ]),
    ).toEqual({ deep_min: 30, light_min: 30, rem_min: 15, awake_min: 5 });
    expect(sleepInput([["awake", 40]])).toBeNull();
    expect(sleepInput([])).toBeNull();
  });

  it("builds one DayInput per logged day, oldest first, with the day's whole log and a 5-minute interval", () => {
    const days = daysFromState(seeded(12));
    expect(days).toHaveLength(7);
    expect(days.map((d) => d.date)).toEqual([...days.map((d) => d.date)].sort());
    expect(days[6]?.date).toBe("2026-03-14");
    const last = days[6];
    expect(last?.hr).toHaveLength(288);
    expect(last?.hr_interval_min).toBe(5);
    // reference (python, same seed and clock): the night that ended on the 14th and its two readings
    expect(last?.sleep).toEqual({ deep_min: 35, light_min: 160, rem_min: 30, awake_min: 55 });
    expect(last?.night_hrv).toBeCloseTo(34.857142857142854, 9);
    expect(last?.resting_hr).toBe(54);
  });

  it("the profile is the twin's: age, sex, the sleep goal as the need, no measured anchors", () => {
    const state = seeded(12);
    expect(profileFromState(state)).toEqual({ age: 30, sex: "other", hr_max: null, resting_hr: null, sleep_need_min: 480 });
    state.profile.sex = "female";
    state.profile.age = 0;
    state.goals.sleep_minutes = 0;
    expect(profileFromState(state)).toEqual({ age: null, sex: "female", hr_max: null, resting_hr: null, sleep_need_min: null });
  });
});

describe("the three scores of the preview equal the python reference for the seeded twin", () => {
  it("seed 1, a late-morning clock: recovery 16, effort 29, rest 54, all building (6 baseline days)", () => {
    const s = todayScores(seeded(12));
    expect(s?.date).toBe("2026-03-14");
    expect([s?.recovery.value, s?.recovery.tier]).toEqual([16, "building"]);
    expect([s?.effort.value, s?.effort.tier]).toEqual([29, "building"]);
    expect([s?.rest.value, s?.rest.tier]).toEqual([54, "building"]);
    expect(s?.recovery.baseline_days).toBe(6);
    expect(s?.recovery.not_possible).toBeNull();
  });

  it("seed 1, 03:00: last night is not logged yet, so rest is not possible and says why", () => {
    const s = todayScores(seeded(3));
    expect([s?.recovery.value, s?.recovery.tier]).toEqual([0, "building"]);
    expect([s?.effort.value, s?.effort.tier]).toEqual([0, "building"]);
    expect(s?.rest.value).toBeNull();
    expect(s?.rest.tier).toBeNull();
    expect(s?.rest.not_possible).toBe("no_sleep");
  });

  it("an empty twin has no scores to show", () => {
    expect(todayScores(new DeviceState())).toBeNull();
  });

  it("scoresUpTo: the last day equals today, earlier days use only the days before, out of range is null", () => {
    const state = seeded(12);
    expect(scoresUpTo(state, 6)).toEqual(todayScores(state));
    const first = scoresUpTo(state, 0);
    expect(first?.date).toBe(daysFromState(state)[0]?.date);
    expect(first?.recovery.baseline_days).toBe(0);
    expect(first?.recovery.tier).toBeNull(); // no baseline yet: not possible
    expect(scoresUpTo(state, 6)?.recovery.tier).toBe("building");
    // baseline days grow as the replay goes on
    const baselines = [0, 1, 2, 3, 4, 5, 6].map((k) => scoresUpTo(state, k)?.recovery.baseline_days ?? -1);
    expect(baselines).toEqual([...baselines].sort((a, b) => a - b));
    expect(baselines[6]).toBe(6);
    expect(scoresUpTo(state, 7)).toBeNull();
    expect(scoresUpTo(state, -1)).toBeNull();
    expect(scoresUpTo(new DeviceState(), 0)).toBeNull();
  });
});

describe("the sparkline series", () => {
  it("steps: 7 totals ending today, null for a day with no log", () => {
    const state = seeded(12);
    const series = stepSeries(state);
    expect(series).toHaveLength(7);
    const today = state.today();
    expect(series[6]).toBe((state.step_days.get(today) ?? []).reduce((n, s) => n + s.steps, 0));
    state.step_days.delete(today - 3);
    expect(stepSeries(state)[3]).toBeNull();
  });

  it("resting heart rate and sleep follow the DayInputs, padded with nulls at the old end", () => {
    const days = daysFromState(seeded(12));
    const rhr = restingHrSeries(days);
    const sleep = sleepSeries(days);
    expect(rhr).toHaveLength(7);
    expect(rhr[6]).toBe(54);
    expect(sleep[6]).toBe(35 + 160 + 30);
    expect(sleepSeries(days.slice(-2))).toEqual([null, null, null, null, null, sleep[5], sleep[6]]);
  });
});

describe("the new words exist in the four languages", () => {
  const keys = ["todayHeading", "todayAria", "scoresSimulated", "scoreAria", "scoreAriaNone", "reason_no_sleep", "reason_no_hrv", "reason_no_baseline", "reason_no_heart_rate", "reason_no_age", "reason_no_resting_hr", "reason_no_heart_rate_reserve", "reason_other", "sparkSteps", "sparkHr", "sparkSleep"] as const;
  it("every table has every key and writes it in lowercase", () => {
    for (const [lang, table] of Object.entries(STUDIO_TABLES)) {
      for (const k of keys) {
        const text = (table as Record<string, string>)[k];
        expect(text, `${lang}.${k}`).toBeTruthy();
        // capitals only for acronyms (HRV)
        expect(text?.replace(/HRV/g, "").toLowerCase(), `${lang}.${k}`).toBe(text?.replace(/HRV/g, ""));
      }
    }
  });
});
