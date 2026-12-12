import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseBrand, validateBrand } from "../src/brand";
import { DEFAULT_GOALS, formatDuration, GOAL_BOUNDS, GOAL_KEYS, mergeGoals, parseDuration, parseGoals } from "../src/today/goals";

describe("goals", () => {
  it("the defaults are 8000 steps, 5 km, 400 kcal, 30 minutes, 8 hours of sleep and sit within their bounds", () => {
    expect(DEFAULT_GOALS).toEqual({ steps: 8000, distanceKm: 5, calories: 400, exerciseMin: 30, sleepMin: 480 });
    for (const key of GOAL_KEYS) {
      const [min, max] = GOAL_BOUNDS[key];
      expect(DEFAULT_GOALS[key]).toBeGreaterThanOrEqual(min);
      expect(DEFAULT_GOALS[key]).toBeLessThanOrEqual(max);
    }
  });

  it("keeps the values within bounds and leaves out the rest", () => {
    expect(parseGoals({ steps: 10000, distanceKm: 0, calories: "400", exerciseMin: 5, sleepMin: 721, extra: 1 })).toEqual({ steps: 10000, exerciseMin: 5 });
    expect(parseGoals({ steps: NaN, calories: Infinity })).toEqual({});
    expect(parseGoals(null)).toEqual({});
    expect(parseGoals("x")).toEqual({});
  });

  it("the bounds themselves are allowed", () => {
    expect(parseGoals({ steps: 1000, distanceKm: 100, sleepMin: 240 })).toEqual({ steps: 1000, distanceKm: 100, sleepMin: 240 });
    expect(parseGoals({ steps: 999, distanceKm: 100.5, sleepMin: 239 })).toEqual({});
  });

  it("merges the person's goals over the app's; a bad value is the app's", () => {
    const app = { ...DEFAULT_GOALS, steps: 6000 };
    expect(mergeGoals(app, { steps: 12000, calories: -5 })).toEqual({ ...app, steps: 12000 });
    expect(mergeGoals(app, undefined)).toEqual(app);
  });
});

describe("sleep goal as hours and minutes", () => {
  it("reads 7:30, 7h30, 7.5 and 7,5 as 450 minutes, and 8 as 480", () => {
    for (const text of ["7:30", "7h30", "7.5", "7,5", " 7:30 ", "7h 30"]) expect(parseDuration(text), text).toBe(450);
    expect(parseDuration("8")).toBe(480);
    expect(parseDuration("8h")).toBe(480);
    expect(parseDuration("450 min")).toBe(450);
  });

  it("refuses what is not a time", () => {
    for (const text of ["", "abc", "7:75", "7:", ":30", "-1", "7:30:00"]) expect(parseDuration(text), text).toBeNull();
  });

  it("shows minutes as h:mm", () => {
    expect(formatDuration(450)).toBe("7:30");
    expect(formatDuration(480)).toBe("8:00");
    expect(formatDuration(65)).toBe("1:05");
    expect(formatDuration(-3)).toBe("0:00");
  });
});

describe("brand.json goals and home", () => {
  it("are read leniently: values out of bounds are dropped, unknown card ids stay for the screen to drop", () => {
    const brand = parseBrand({ goals: { steps: 12000, distanceKm: 500 }, home: { cards: ["sleep", 4, "nope"] } });
    expect(brand.goals).toEqual({ steps: 12000 });
    expect(brand.home).toEqual({ cards: ["sleep", "nope"] });
  });

  it("are absent when the file has none", () => {
    const brand = parseBrand({ name: "x" });
    expect(brand.goals).toBeUndefined();
    expect(brand.home).toBeUndefined();
  });

  it("the schema refuses goals outside the bounds and unknown goal names", () => {
    const good = { name: "x", features: ["today"] };
    expect(validateBrand({ ...good, goals: { steps: 8000, sleepMin: 480 }, home: { cards: ["activity"] } })).toEqual([]);
    expect(validateBrand({ ...good, goals: { steps: 5 } })[0]).toMatch(/^goals\.steps: must be at least 1000/);
    expect(validateBrand({ ...good, goals: { distance: 5 } })[0]).toMatch(/^goals\.distance: is not a known field/);
    expect(validateBrand({ ...good, home: { cards: ["Activity"] } })[0]).toMatch(/^home\.cards\[0\]:/);
    expect(validateBrand({ ...good, home: { cards: ["sleep", "sleep"] } })[0]).toMatch(/^home\.cards: items must be unique/);
  });

  it("the shipped brand has today first and its goals are the app's defaults", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const raw = JSON.parse(readFileSync(path.join(here, "../public/brand.json"), "utf8")) as { features: string[]; goals: unknown };
    expect(raw.features[0]).toBe("today");
    expect(parseGoals(raw.goals)).toEqual(DEFAULT_GOALS);
  });
});
