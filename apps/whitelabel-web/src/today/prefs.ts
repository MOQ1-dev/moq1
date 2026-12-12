// What the person chose on the Today screen, kept on this device only: the order of the cards,
// their own goals, the alert thresholds and whether they closed the first-run card. Nothing here is
// sent anywhere. A value that is wrong or out of bounds is ignored when it is read, so the app's
// defaults apply. (The key is listed in privacy/data.ts, so "delete my data" removes it.)

import { DEFAULT_GOALS, GOAL_BOUNDS, mergeGoals, parseGoals, type GoalKey, type Goals } from "./goals";
import { defaultStorage, type StorageLike } from "../store";

export const TODAY_KEY = "today.v1";

export interface AlertSettings {
  /** Alert when the battery is at or below this percent (not charging). */
  lowBatteryPct: number;
  /** Alert when nothing has come from the device for this many hours. */
  noDataHours: number;
}
export const DEFAULT_ALERTS: AlertSettings = { lowBatteryPct: 20, noDataHours: 12 };
export const ALERT_BOUNDS: Record<keyof AlertSettings, readonly [number, number]> = {
  lowBatteryPct: [5, 50],
  noDataHours: [1, 72],
};

interface Stored {
  order?: string[];
  goals?: Partial<Goals>;
  alerts?: Partial<AlertSettings>;
  onboardingDismissed?: boolean;
}

function parse(raw: string | null): Stored {
  if (!raw) return {};
  try {
    const o: unknown = JSON.parse(raw);
    if (typeof o !== "object" || o === null) return {};
    const r = o as Record<string, unknown>;
    const out: Stored = {};
    if (Array.isArray(r.order)) out.order = r.order.filter((x): x is string => typeof x === "string");
    const goals = parseGoals(r.goals);
    if (Object.keys(goals).length > 0) out.goals = goals;
    out.alerts = parseAlerts(r.alerts);
    if (r.onboardingDismissed === true) out.onboardingDismissed = true;
    return out;
  } catch {
    return {};
  }
}

export function parseAlerts(raw: unknown): Partial<AlertSettings> {
  const out: Partial<AlertSettings> = {};
  if (typeof raw !== "object" || raw === null) return out;
  const r = raw as Record<string, unknown>;
  for (const key of Object.keys(ALERT_BOUNDS) as (keyof AlertSettings)[]) {
    const v = r[key];
    const [min, max] = ALERT_BOUNDS[key];
    if (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max) out[key] = v;
  }
  return out;
}

export class TodayPrefs {
  private data: Stored;
  private readonly listeners = new Set<() => void>();
  /** The app's goals: the built-in defaults with the brand's on top. */
  readonly appGoals: Goals;

  constructor(
    brandGoals: Partial<Goals> | undefined = undefined,
    private readonly storage: StorageLike | null = defaultStorage(),
  ) {
    this.appGoals = mergeGoals(DEFAULT_GOALS, brandGoals);
    this.data = this.read();
  }

  private read(): Stored {
    try {
      return parse(this.storage?.getItem(TODAY_KEY) ?? null);
    } catch {
      return {};
    }
  }

  private save(): void {
    try {
      this.storage?.setItem(TODAY_KEY, JSON.stringify(this.data));
    } catch {
      // full or blocked: the choice lives until the page closes
    }
    for (const cb of [...this.listeners]) cb();
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** The saved order of the cards, if the person set one. */
  order(): string[] | undefined {
    return this.data.order;
  }

  setOrder(ids: readonly string[]): void {
    this.data = { ...this.data, order: [...ids] };
    this.save();
  }

  /** The goals in use: the app's, with the person's own on top. */
  goals(): Goals {
    return mergeGoals(this.appGoals, this.data.goals);
  }

  /** Set one goal. False (and nothing saved) when the value is not a number within its bounds. */
  setGoal(key: GoalKey, value: number): boolean {
    const [min, max] = GOAL_BOUNDS[key];
    if (!Number.isFinite(value) || value < min || value > max) return false;
    this.data = { ...this.data, goals: { ...this.data.goals, [key]: value } };
    this.save();
    return true;
  }

  /** "reset to the app's defaults". */
  resetGoals(): void {
    const { goals: _gone, ...rest } = this.data;
    this.data = rest;
    this.save();
  }

  hasOwnGoals(): boolean {
    return this.data.goals !== undefined;
  }

  alerts(): AlertSettings {
    return { ...DEFAULT_ALERTS, ...this.data.alerts };
  }

  setAlert(key: keyof AlertSettings, value: number): boolean {
    const [min, max] = ALERT_BOUNDS[key];
    if (!Number.isFinite(value) || value < min || value > max) return false;
    this.data = { ...this.data, alerts: { ...this.data.alerts, [key]: value } };
    this.save();
    return true;
  }

  onboardingDismissed(): boolean {
    return this.data.onboardingDismissed === true;
  }

  dismissOnboarding(): void {
    this.data = { ...this.data, onboardingDismissed: true };
    this.save();
  }

  reopenOnboarding(): void {
    const { onboardingDismissed: _gone, ...rest } = this.data;
    this.data = rest;
    this.save();
  }
}
