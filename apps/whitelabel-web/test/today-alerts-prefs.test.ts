import { describe, expect, it } from "vitest";
import { LANGS, translate } from "../src/i18n";
import type { StorageLike } from "../src/store";
import { computeAlerts, type AlertInput } from "../src/today/alerts";
import { DEFAULT_ALERTS, parseAlerts, TODAY_KEY, TodayPrefs } from "../src/today/prefs";
import { DEFAULT_GOALS } from "../src/today/goals";

const NOW = 1_800_000_000_000;
const HOUR = 3_600_000;

const input = (over: Partial<AlertInput> = {}): AlertInput => ({
  conditions: { lowBattery: false, notWorn: false, battery: { level: 80, charging: false } },
  linkUp: true,
  lastPacketAt: NOW - 1000,
  now: NOW,
  settings: DEFAULT_ALERTS,
  ...over,
});

describe("alerts", () => {
  it("none when everything is fine", () => {
    expect(computeAlerts(input())).toEqual([]);
  });

  it("a lost link is an error, and the no-data alert does not pile on it", () => {
    const alerts = computeAlerts(input({ linkUp: false, lastPacketAt: NOW - 20 * HOUR }));
    expect(alerts.map((a) => [a.id, a.level])).toEqual([["link", "error"]]);
  });

  it("low battery: at or below the limit, and not while charging", () => {
    const at = (level: number, charging = false) => computeAlerts(input({ conditions: { lowBattery: false, notWorn: false, battery: { level, charging } } })).map((a) => a.id);
    expect(at(20)).toEqual(["battery"]);
    expect(at(21)).toEqual([]);
    expect(at(5, true)).toEqual([]);
    // the limit is the person's to set
    const custom = computeAlerts(input({ settings: { ...DEFAULT_ALERTS, lowBatteryPct: 40 }, conditions: { lowBattery: false, notWorn: false, battery: { level: 35, charging: false } } }));
    expect(custom.map((a) => a.id)).toEqual(["battery"]);
  });

  it("no data for N hours: from N on, with the hours counted in the message", () => {
    expect(computeAlerts(input({ lastPacketAt: NOW - 11.9 * HOUR }))).toEqual([]);
    const alerts = computeAlerts(input({ lastPacketAt: NOW - 13 * HOUR }));
    expect(alerts.map((a) => a.id)).toEqual(["noData"]);
    expect(alerts[0]?.what.params).toEqual({ hours: 13 });
    expect(computeAlerts(input({ lastPacketAt: NOW - 3 * HOUR, settings: { ...DEFAULT_ALERTS, noDataHours: 2 } })).map((a) => a.id)).toEqual(["noData"]);
  });

  it("says nothing about data before the session has seen a packet", () => {
    expect(computeAlerts(input({ lastPacketAt: null }))).toEqual([]);
  });

  it("not worn is an information, last in the list", () => {
    const alerts = computeAlerts(input({ conditions: { lowBattery: false, notWorn: true, battery: { level: 10, charging: false } } }));
    expect(alerts.map((a) => [a.id, a.level])).toEqual([
      ["battery", "warning"],
      ["notWorn", "info"],
    ]);
  });

  it("no device yet (no conditions) gives no battery or worn alert", () => {
    expect(computeAlerts(input({ conditions: undefined }))).toEqual([]);
  });

  it("every alert says what happened and what to do, in all four languages", () => {
    const all = computeAlerts(input({ linkUp: false, conditions: { lowBattery: true, notWorn: true, battery: { level: 3, charging: false } } }));
    const noData = computeAlerts(input({ lastPacketAt: NOW - 30 * HOUR }));
    for (const alert of [...all, ...noData]) {
      for (const lang of LANGS) {
        for (const m of [alert.what, alert.todo]) {
          const text = translate(lang, m.key, m.params);
          expect(text.length, `${lang} ${m.key}`).toBeGreaterThan(10);
          expect(text, `${lang} ${m.key}`).not.toMatch(/\{/); // every parameter was filled
        }
      }
    }
  });
});

class MemoryStorage implements StorageLike {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

describe("what the person chose (prefs)", () => {
  it("starts with the app's goals and the default alert limits", () => {
    const prefs = new TodayPrefs(undefined, new MemoryStorage());
    expect(prefs.goals()).toEqual(DEFAULT_GOALS);
    expect(prefs.alerts()).toEqual(DEFAULT_ALERTS);
    expect(prefs.order()).toBeUndefined();
    expect(prefs.onboardingDismissed()).toBe(false);
  });

  it("the brand's goals are the app's goals; the person's own win over them; reset goes back to the brand's", () => {
    const storage = new MemoryStorage();
    const prefs = new TodayPrefs({ steps: 6000, sleepMin: 420 }, storage);
    expect(prefs.goals()).toEqual({ ...DEFAULT_GOALS, steps: 6000, sleepMin: 420 });
    expect(prefs.setGoal("steps", 9000)).toBe(true);
    expect(prefs.goals().steps).toBe(9000);
    expect(prefs.hasOwnGoals()).toBe(true);
    prefs.resetGoals();
    expect(prefs.goals().steps).toBe(6000);
    expect(prefs.hasOwnGoals()).toBe(false);
  });

  it("refuses a goal out of bounds and keeps the old one", () => {
    const prefs = new TodayPrefs(undefined, new MemoryStorage());
    expect(prefs.setGoal("steps", 10)).toBe(false);
    expect(prefs.setGoal("steps", Number.NaN)).toBe(false);
    expect(prefs.setGoal("sleepMin", 900)).toBe(false);
    expect(prefs.goals()).toEqual(DEFAULT_GOALS);
    expect(prefs.setAlert("lowBatteryPct", 90)).toBe(false);
    expect(prefs.setAlert("noDataHours", 0)).toBe(false);
    expect(prefs.alerts()).toEqual(DEFAULT_ALERTS);
  });

  it("keeps order, goals, alert limits and the first-run flag for the next visit", () => {
    const storage = new MemoryStorage();
    const first = new TodayPrefs(undefined, storage);
    first.setOrder(["sleep", "activity"]);
    first.setGoal("exerciseMin", 45);
    first.setAlert("noDataHours", 6);
    first.dismissOnboarding();
    const next = new TodayPrefs(undefined, storage);
    expect(next.order()).toEqual(["sleep", "activity"]);
    expect(next.goals().exerciseMin).toBe(45);
    expect(next.alerts().noDataHours).toBe(6);
    expect(next.onboardingDismissed()).toBe(true);
    next.reopenOnboarding();
    expect(new TodayPrefs(undefined, storage).onboardingDismissed()).toBe(false);
  });

  it("the first-run card flag is only ever set by dismissing it", () => {
    const storage = new MemoryStorage();
    storage.setItem(TODAY_KEY, JSON.stringify({ onboardingDismissed: "yes" }));
    expect(new TodayPrefs(undefined, storage).onboardingDismissed()).toBe(false);
  });

  it("ignores what is not valid in storage, value by value", () => {
    const storage = new MemoryStorage();
    storage.setItem(TODAY_KEY, JSON.stringify({ order: ["heart", 3], goals: { steps: 1, calories: 600 }, alerts: { lowBatteryPct: 99, noDataHours: 24 } }));
    const prefs = new TodayPrefs(undefined, storage);
    expect(prefs.order()).toEqual(["heart"]);
    expect(prefs.goals()).toEqual({ ...DEFAULT_GOALS, calories: 600 });
    expect(prefs.alerts()).toEqual({ lowBatteryPct: 20, noDataHours: 24 });
  });

  it("survives garbage, a missing storage and a storage that throws", () => {
    const garbage = new MemoryStorage();
    garbage.setItem(TODAY_KEY, "{not json");
    expect(new TodayPrefs(undefined, garbage).goals()).toEqual(DEFAULT_GOALS);
    const none = new TodayPrefs(undefined, null);
    none.setOrder(["sleep"]);
    expect(none.order()).toEqual(["sleep"]); // kept until the page closes
    const broken: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    const prefs = new TodayPrefs(undefined, broken);
    expect(prefs.setGoal("steps", 9000)).toBe(true);
    expect(prefs.goals().steps).toBe(9000);
  });

  it("tells its listeners about a change", () => {
    const prefs = new TodayPrefs(undefined, new MemoryStorage());
    let calls = 0;
    const off = prefs.onChange(() => (calls += 1));
    prefs.setOrder(["sleep"]);
    prefs.dismissOnboarding();
    off();
    prefs.reopenOnboarding();
    expect(calls).toBe(2);
  });

  it("alert limits parse within bounds", () => {
    expect(parseAlerts({ lowBatteryPct: 5, noDataHours: 72 })).toEqual({ lowBatteryPct: 5, noDataHours: 72 });
    expect(parseAlerts({ lowBatteryPct: 4, noDataHours: 73 })).toEqual({});
    expect(parseAlerts(7)).toEqual({});
  });
});
