// The history-to-inputs helpers against the rules of twin/analytics/from_history.py (the same cases
// as tests/test_scores.py, plus the edges of each rule).

import { describe, expect, it } from "vitest";
import { dailyScores, dayInput, nightHrv, restingHr, sleepInput } from "../src/analytics";

describe("restingHr", () => {
  it("takes the three lowest night values", () => {
    const values = [0, 60, 52, 50, 70, 51, ...new Array(300).fill(90)];
    expect(restingHr(values)).toBeCloseTo(51, 12);
  });

  it("looks only at the first 84 five-minute slots (00:00 to 07:00)", () => {
    const values = [...new Array(84).fill(80), 40, 41, 42];
    expect(restingHr(values)).toBe(80);
    expect(restingHr(values.slice(0, 85))).toBe(80);
  });

  it("uses fewer than three values when there are fewer, and skips zeros", () => {
    expect(restingHr([0, 0, 58, 0, 62])).toBe(60);
    expect(restingHr([0, 0, 0])).toBeNull();
    expect(restingHr([])).toBeNull();
  });

  it("follows the slot length it is given", () => {
    // 15-minute slots: the night is the first 28 values
    const values = [...new Array(28).fill(70), 30];
    expect(restingHr(values, 15)).toBe(70);
    expect(restingHr([...new Array(27).fill(70), 30], 15)).toBeCloseTo((70 + 70 + 30) / 3, 12);
  });

  it("does not change the list it was given", () => {
    const values = [60, 50, 55];
    restingHr(values);
    expect(values).toEqual([60, 50, 55]);
  });
});

describe("nightHrv", () => {
  it("is the mean of the non-zero values of the first 14 half-hour slots", () => {
    const values = [0, 40, 50, 60, ...new Array(10).fill(0), 999, 999];
    expect(nightHrv(values)).toBe(50);
  });

  it("ignores everything after 07:00 and is null with no value", () => {
    expect(nightHrv([...new Array(14).fill(0), 80, 90])).toBeNull();
    expect(nightHrv([])).toBeNull();
  });

  it("follows the slot length it is given", () => {
    expect(nightHrv([10, 20, 30, 40], 210)).toBe(15); // 07:00 holds 2 slots of 210 minutes
  });
});

describe("sleepInput", () => {
  it("sums the minutes per named stage", () => {
    expect(
      sleepInput([
        ["light", 200],
        ["deep", 60],
        ["rem", 80],
        ["awake", 15],
        ["light", 40],
      ]),
    ).toEqual({ deep_min: 60, light_min: 240, rem_min: 80, awake_min: 15 });
  });

  it("leaves out a stage the spec does not name", () => {
    expect(
      sleepInput([
        ["1", 30],
        ["deep", 60],
        ["bogus", 99],
      ]),
    ).toEqual({ deep_min: 60, light_min: 0, rem_min: 0, awake_min: 0 });
  });

  it("is null when nothing was asleep", () => {
    expect(sleepInput([])).toBeNull();
    expect(sleepInput([["awake", 90]])).toBeNull();
  });

  it("does not take names from the object prototype", () => {
    expect(sleepInput([["constructor", 5], ["__proto__", 5]])).toBeNull();
  });
});

describe("dayInput", () => {
  it("builds one day from its logs", () => {
    const hr = [0, 60, 52, 50, 70, 51, ...new Array(10).fill(90)];
    const day = dayInput({
      date: "2026-12-10",
      sleepStages: [
        ["deep", 90],
        ["light", 240],
        ["rem", 80],
        ["awake", 20],
      ],
      hrvValues: [0, 40, 60],
      hrValues: hr,
    });
    expect(day).toEqual({
      date: "2026-12-10",
      sleep: { deep_min: 90, light_min: 240, rem_min: 80, awake_min: 20 },
      night_hrv: 50,
      resting_hr: 51,
      hr,
      hr_interval_min: 5,
    });
    expect(day.hr).not.toBe(hr); // a copy
  });

  it("leaves what is missing empty, never made up", () => {
    expect(dayInput({ date: "2026-12-10" })).toEqual({
      date: "2026-12-10",
      sleep: null,
      night_hrv: null,
      resting_hr: null,
      hr: [],
      hr_interval_min: 5,
    });
    expect(dayInput({ date: "d", sleepStages: [["awake", 30]], hrIntervalMin: 10 }).hr_interval_min).toBe(10);
  });

  it("feeds dailyScores: a missing night and a missing HRV say not possible", () => {
    const ordinary = (n: number) =>
      dayInput({
        date: `2026-12-0${n + 1}`,
        sleepStages: [["deep", 90], ["light", 250], ["rem", 90], ["awake", 15]],
        hrvValues: [0, 50 + n, 52, 55],
        hrValues: [55, 52, 50, 58, ...new Array(80).fill(70), ...new Array(40).fill(95)],
      });
    const days = [0, 1, 2, 3, 4].map(ordinary);
    days.push(dayInput({ date: "2026-12-06", hrValues: new Array(96).fill(0) }));
    const out = dailyScores(days, { age: null, sex: "other", hr_max: 190, resting_hr: null, sleep_need_min: null });
    expect(out.rest.not_possible).toBe("no_sleep");
    expect(out.recovery.not_possible).toBe("no_hrv");
    expect(out.effort.not_possible).toBe("no_heart_rate");
  });
});
