// The daily scores port against the golden vectors sdk/vectors/scores.json (written from the
// python reference by `moq1 sdk`, never edited by hand). Every case, every day must give the
// same answer; the behaviour checks below were written from each case's `expect` list.

import { describe, expect, it } from "vitest";
import {
  BASELINE_WINDOW,
  SCORE_LANGUAGES,
  SCORE_STRINGS,
  dailyScores,
  hrMaxTanaka,
  roundHalfUp,
  scoreString,
  type DailyScores,
  type DayInput,
  type ScoreProfile,
  type ScoreResult,
} from "../src/analytics";

interface ScoreCase {
  name: string;
  profile: ScoreProfile;
  days: DayInput[];
  expect: string[];
  expected: DailyScores[];
}

interface ScoreVectors {
  round_half_up: Array<[number, number]>;
  hr_max_tanaka: Array<[number, number]>;
  strings: Record<string, Record<string, string>>;
  cases: ScoreCase[];
}

const files = import.meta.glob("../../vectors/scores.json", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const vectors = JSON.parse(Object.values(files)[0] as string) as ScoreVectors;

const NAMES = ["recovery", "effort", "rest"] as const;

function allScores(c: ScoreCase): DailyScores[] {
  return c.days.map((_, i) => dailyScores(c.days, c.profile, i));
}

function byName(name: string): ScoreCase {
  const found = vectors.cases.find((c) => c.name === name);
  if (!found) throw new Error(`case not in vectors: ${name}`);
  return found;
}

function near(actual: number, want: number): void {
  const tol = 1e-9 * Math.max(1, Math.abs(want));
  expect(Math.abs(actual - want)).toBeLessThanOrEqual(tol);
}

describe("scores vectors file", () => {
  it("is found and has cases", () => {
    expect(Object.keys(files)).toHaveLength(1);
    expect(vectors.cases.length).toBeGreaterThan(0);
  });

  it("rounds halves up", () => {
    for (const [x, want] of vectors.round_half_up) {
      expect(roundHalfUp(x) + 0).toBe(want + 0);
    }
  });

  it("predicts the max heart rate", () => {
    for (const [age, want] of vectors.hr_max_tanaka) {
      expect(Math.abs(hrMaxTanaka(age) - want)).toBeLessThanOrEqual(1e-12);
    }
  });

  it("carries the same strings", () => {
    expect(SCORE_STRINGS).toEqual(vectors.strings);
    expect(Object.keys(vectors.strings)).toEqual([...SCORE_LANGUAGES]);
  });

  it("falls back to english", () => {
    expect(scoreString("xx", "rest")).toBe("rest");
    expect(scoreString("pt-BR", "rest")).toBe("descanso");
    expect(scoreString("fr", "rest")).toBe("repos");
  });
});

describe.each(vectors.cases.map((c) => [c.name, c] as const))("scores case: %s", (_name, c) => {
  it("has one expected entry per day", () => {
    expect(c.expected).toHaveLength(c.days.length);
  });

  it("matches the reference on every day", () => {
    c.days.forEach((_, i) => {
      const got = dailyScores(c.days, c.profile, i);
      const want = c.expected[i] as DailyScores;
      expect(got.date).toBe(want.date);
      for (const n of NAMES) {
        const g = got[n];
        const w = want[n];
        const at = `${c.name} day ${i} ${n}`;
        expect(g.score, at).toBe(w.score);
        expect(g.value, at).toBe(w.value);
        expect(g.tier, at).toBe(w.tier);
        expect(g.baseline_days, at).toBe(w.baseline_days);
        expect(g.not_possible, at).toBe(w.not_possible);
        expect(g.missing, at).toEqual(w.missing);
        expect(Object.keys(g.parts), at).toEqual(Object.keys(w.parts));
        for (const [k, v] of Object.entries(w.parts)) near(g.parts[k] as number, v);
      }
    });
  });

  it("never lets a baseline pass the window and keeps tiers honest", () => {
    for (const s of allScores(c)) {
      for (const n of NAMES) {
        const r = s[n];
        expect(r.baseline_days).toBeLessThanOrEqual(BASELINE_WINDOW);
        if (r.value === null) {
          expect(r.tier).toBeNull();
          expect(r.not_possible).not.toBeNull();
        } else if (n !== "effort") {
          const want =
            r.baseline_days >= 14 ? "solid" : r.baseline_days >= 3 ? "building" : "calibrating";
          expect(r.tier).toBe(want);
        }
      }
    }
  });
});

describe("pre-registered behaviour", () => {
  const last = (c: ScoreCase): DailyScores => dailyScores(c.days, c.profile);
  const isNumber = (r: ScoreResult): boolean => typeof r.value === "number";

  it("baseline weeks: no baseline on day 1, tiers climb, rest and effort are numbers", () => {
    const c = byName("baseline weeks");
    const all = allScores(c);
    expect(all[0]?.recovery.value).toBeNull();
    expect(all[0]?.recovery.not_possible).toBe("no_baseline");
    expect(all[2]?.recovery.tier).toBe("calibrating");
    expect(all[3]?.recovery.tier).toBe("building");
    expect(all[13]?.recovery.tier).toBe("building");
    expect(all[14]?.recovery.tier).toBe("solid");
    for (const s of all) {
      expect(isNumber(s.rest)).toBe(true);
      expect(isNumber(s.effort)).toBe(true);
    }
  });

  it("hard day then a bad night: effort peaks, then recovery and rest bottom out", () => {
    const c = byName("hard day then a bad night");
    const all = allScores(c);
    const n = all.length;
    const effort = all.map((s) => s.effort.value as number);
    const hard = effort.indexOf(Math.max(...effort));
    expect(hard).toBe(n - 2);
    for (let i = 0; i < n; i++) {
      if (i !== hard) expect(effort[hard] as number).toBeGreaterThan(effort[i] as number);
    }
    const lastDay = all[n - 1] as DailyScores;
    for (const s of all.slice(1, n - 1)) {
      expect(lastDay.recovery.value as number).toBeLessThan(s.recovery.value as number);
    }
    for (const s of all.slice(0, n - 1)) {
      expect(lastDay.rest.value as number).toBeLessThan(s.rest.value as number);
    }
  });

  it("no sleep recorded: rest not possible, recovery still a number", () => {
    const s = last(byName("no sleep recorded"));
    expect(s.rest.value).toBeNull();
    expect(s.rest.not_possible).toBe("no_sleep");
    expect(isNumber(s.recovery)).toBe(true);
    expect(s.recovery.missing).toContain("sleep");
  });

  it("no HRV: recovery not possible", () => {
    const s = last(byName("no HRV"));
    expect(s.recovery.value).toBeNull();
    expect(s.recovery.not_possible).toBe("no_hrv");
  });

  it("no resting HR: recovery a number, resting_hr listed as missing", () => {
    const s = last(byName("no resting HR"));
    expect(isNumber(s.recovery)).toBe(true);
    expect(s.recovery.missing).toContain("resting_hr");
  });

  it("no heart-rate readings: effort not possible", () => {
    const s = last(byName("no heart-rate readings"));
    expect(s.effort.value).toBeNull();
    expect(s.effort.not_possible).toBe("no_heart_rate");
  });

  it("wearer sets HR max and rest: effort solid from day 1", () => {
    const all = allScores(byName("wearer sets HR max and rest, male"));
    for (const s of all) {
      expect(isNumber(s.effort)).toBe(true);
      expect(s.effort.tier).toBe("solid");
      expect(s.effort.missing).toEqual([]);
    }
  });

  it("female, no age and no HR max: effort not possible, rest uses 8 h", () => {
    const s = last(byName("female, no age and no HR max"));
    expect(s.effort.not_possible).toBe("no_age");
    expect(s.rest.parts["need_min"]).toBe(480);
  });

  it("longer than the window: baseline_days stops at 28", () => {
    const all = allScores(byName("longer than the baseline window"));
    const top = Math.max(...all.map((s) => s.recovery.baseline_days));
    expect(top).toBe(BASELINE_WINDOW);
    for (const s of all) expect(s.recovery.baseline_days).toBeLessThanOrEqual(28);
  });
});
