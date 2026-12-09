// The wellness records the webhook sends and the JSON export writes. One shape for both, so what
// a builder learns from one applies to the other. Only wellness numbers and times: no names, no
// emails, no device addresses. Times are ISO 8601 in UTC, taken from this browser's clock.

import type { SleepNight } from "./readings";
import { nightTimes, type StoredItem } from "./store";
import type { WorkoutSummary } from "./workout";

export const SESSION_SCHEMA = "moq1.session.v1";
export const HISTORY_SCHEMA = "moq1.history.v1";

export interface WorkoutRecord {
  startedAt: string;
  endedAt: string;
  durationSec: number;
  /** Duration without the time the link was down. */
  activeSec: number;
  avgHr: number | null;
  maxHrSeen: number | null;
  /** Heart-rate readings the averages come from. */
  samples: number;
  /** Steps counted during the workout, or null when the device sent none. */
  steps: number | null;
  /** Seconds in zones 0 (below zone 1) to 5. */
  zoneSec: number[];
  /** How many times the link dropped during the workout. */
  linkDrops: number;
  /** The maximum heart rate the zones were computed from (a setting, not a measurement). */
  maxHrSetting: number;
}

export interface SleepRecord {
  /** The date the night ended, local, YYYY-MM-DD. */
  date: string;
  start: string;
  end: string;
  totalMinutes: number;
  /** Stage name from the spec, or the raw number when the spec has no name for it. */
  stages: { stage: string | number; minutes: number }[];
}

const iso = (ms: number): string => new Date(ms).toISOString();

export function workoutRecord(s: WorkoutSummary): WorkoutRecord {
  return {
    startedAt: iso(s.startedAt),
    endedAt: iso(s.endedAt),
    durationSec: Math.round(s.durationMs / 1000),
    activeSec: Math.round(s.activeMs / 1000),
    avgHr: s.avgHr,
    maxHrSeen: s.maxHrSeen,
    samples: s.samples,
    steps: s.steps,
    zoneSec: s.zoneMs.map((ms) => Math.round(ms / 1000)),
    linkDrops: s.gaps.length,
    maxHrSetting: s.maxHr,
  };
}

/** A night as a record. `readAt` is when the night was read from the band: the day offsets in the
 *  band's answer count back from it. */
export function sleepRecord(night: SleepNight, readAt: Date): SleepRecord {
  const { startAt, endAt, id } = nightTimes(night, readAt);
  return {
    date: id,
    start: iso(startAt),
    end: iso(endAt),
    totalMinutes: night.stages.reduce((t, s) => t + s.minutes, 0),
    stages: night.stages.map((s) => ({ stage: s.stage, minutes: s.minutes })),
  };
}

export function recordsOf(items: readonly StoredItem[]): { workouts: WorkoutRecord[]; sleep: SleepRecord[] } {
  const workouts: WorkoutRecord[] = [];
  const sleep: SleepRecord[] = [];
  for (const item of items) {
    if (item.kind === "workout") workouts.push(workoutRecord(item.summary));
    else sleep.push(sleepRecord(item.night, new Date(item.fetchedAt)));
  }
  return { workouts, sleep };
}
