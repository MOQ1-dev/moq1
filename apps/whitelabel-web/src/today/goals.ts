// Daily goals of the Today screen: steps, distance, calories, exercise minutes and sleep. The
// app's defaults come from here or from brand.json `goals`; the user's own values are stored
// locally (see prefs.ts). Every value is bounded, so a bad file or a bad input never gives a goal
// of zero (which would divide by zero in a progress bar).

export interface Goals {
  steps: number;
  distanceKm: number;
  calories: number;
  exerciseMin: number;
  /** Sleep goal in minutes. */
  sleepMin: number;
}

export const GOAL_KEYS = ["steps", "distanceKm", "calories", "exerciseMin", "sleepMin"] as const;
export type GoalKey = (typeof GOAL_KEYS)[number];

export const DEFAULT_GOALS: Goals = { steps: 8000, distanceKm: 5, calories: 400, exerciseMin: 30, sleepMin: 480 };

export const GOAL_BOUNDS: Record<GoalKey, readonly [number, number]> = {
  steps: [1000, 100000],
  distanceKm: [0.5, 100],
  calories: [50, 5000],
  exerciseMin: [5, 600],
  sleepMin: [240, 720],
};

function within(v: unknown, key: GoalKey): number | undefined {
  if (typeof v !== "number" || !Number.isFinite(v)) return undefined;
  const [min, max] = GOAL_BOUNDS[key];
  return v >= min && v <= max ? v : undefined;
}

/** The goals found in `raw` (an object of numbers); a missing or out-of-bounds value is left out. */
export function parseGoals(raw: unknown): Partial<Goals> {
  if (typeof raw !== "object" || raw === null) return {};
  const o = raw as Record<string, unknown>;
  const out: Partial<Goals> = {};
  for (const key of GOAL_KEYS) {
    const v = within(o[key], key);
    if (v !== undefined) out[key] = v;
  }
  return out;
}

/** Complete goals: `base` (the app's defaults) with the valid values of `own` on top. */
export function mergeGoals(base: Goals, own: unknown): Goals {
  return { ...base, ...parseGoals(own) };
}

/** "7:30" or "7h30" or "7.5" (hours) or "450" with `m`: minutes of sleep, or null when not a time. */
export function parseDuration(text: string): number | null {
  const t = text.trim().toLowerCase();
  let minutes: number | null = null;
  // "7:30", "7h30", "7h 30" or "8h"; a colon needs its minutes
  let m = /^(\d{1,2})\s*(?::\s*(\d{1,2})|h\s*(\d{1,2})?)\s*(?:m|min)?$/.exec(t);
  if (m) {
    const mins = m[2] !== undefined ? Number(m[2]) : m[3] !== undefined ? Number(m[3]) : 0;
    if (mins < 60) minutes = Number(m[1]) * 60 + mins;
  } else if ((m = /^(\d{1,3}(?:[.,]\d+)?)$/.exec(t))) {
    minutes = Math.round(Number(m[1].replace(",", ".")) * 60);
  } else if ((m = /^(\d{1,4})\s*(?:m|min)$/.exec(t))) {
    minutes = Number(m[1]);
  }
  return minutes !== null && Number.isFinite(minutes) ? minutes : null;
}

/** 450 -> "7:30". */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
