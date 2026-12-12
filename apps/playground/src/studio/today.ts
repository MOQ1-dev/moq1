// The "today" header of the preview and the 7-day sparklines: what they read from the twin's state.
//
// `daysFromState` and `profileFromState` MIRROR twin/analytics/from_history.py (the python
// reference). They should switch to the SDK helper once one exists (a later run adds it); until
// then keep the two in step by hand, rule by rule:
//
// - sleep: the night that ended on that date, minutes per stage summed; awake spells are awake_min.
//   no asleep minutes (deep + light + rem) means no sleep.
// - night HRV: the mean of the non-zero HRV log values between 00:00 and 07:00 (30-minute slots).
// - resting HR: the mean of the 3 lowest non-zero heart-rate log values between 00:00 and 07:00
//   (5-minute slots). a simple, stated approximation of a resting heart rate.
// - hr: the day's whole heart-rate log, 0 = no reading.
//
// The score formulas are NOT here: `dailyScores` of @moq1/sdk does them (never write a copy).
// Display only, nothing is sent. Scores are estimates, not medical.

import { dailyScores, type DailyScores, type DayInput, type ScoreProfile, type SleepNight } from "@moq1/sdk";
import { HR_SLOT_MINUTES, HRV_SLOT_MINUTES, type DeviceState } from "@moq1/twin";

const NIGHT_END_MIN = 7 * 60;
export const SPARK_DAYS = 7;

/** A twin day number (whole days since 1970-01-01) as an ISO date, like python's date.isoformat(). */
export function dayIso(day: number): string {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

export function nightHrv(values: readonly number[], slotMinutes = HRV_SLOT_MINUTES): number | null {
  const night = values.slice(0, Math.floor(NIGHT_END_MIN / slotMinutes)).filter((v) => v > 0);
  return night.length ? night.reduce((a, b) => a + b, 0) / night.length : null;
}

export function restingHr(values: readonly number[], slotMinutes = HR_SLOT_MINUTES): number | null {
  const night = values
    .slice(0, Math.floor(NIGHT_END_MIN / slotMinutes))
    .filter((v) => v > 0)
    .sort((a, b) => a - b)
    .slice(0, 3);
  return night.length ? night.reduce((a, b) => a + b, 0) / night.length : null;
}

export function sleepInput(stages: readonly (readonly [string, number])[]): SleepNight | null {
  const out: SleepNight = { deep_min: 0, light_min: 0, rem_min: 0, awake_min: 0 };
  for (const [name, minutes] of stages) {
    if (name === "deep") out.deep_min += minutes;
    else if (name === "light") out.light_min += minutes;
    else if (name === "rem") out.rem_min += minutes;
    else if (name === "awake") out.awake_min += minutes;
  }
  return out.deep_min + out.light_min + out.rem_min > 0 ? out : null;
}

/** One DayInput per day the twin has a log for, oldest first. */
export function daysFromState(state: DeviceState): DayInput[] {
  const nights = new Map(state.sleep_log.map((n) => [n.day, n] as const));
  const days = new Set<number>([...state.hr_days.keys(), ...state.hrv_days.keys(), ...nights.keys()]);
  return [...days]
    .sort((a, b) => a - b)
    .map((day) => {
      const night = nights.get(day);
      const hr = state.hr_days.get(day) ?? [];
      return {
        date: dayIso(day),
        sleep: night ? sleepInput(night.stages) : null,
        night_hrv: nightHrv(state.hrv_days.get(day) ?? []),
        resting_hr: restingHr(hr),
        hr: [...hr],
        hr_interval_min: HR_SLOT_MINUTES,
      };
    });
}

export function profileFromState(state: DeviceState): ScoreProfile {
  const p = state.profile;
  return {
    age: p.age || null,
    sex: p.sex === "male" || p.sex === "female" ? p.sex : "other",
    hr_max: null,
    resting_hr: null,
    sleep_need_min: state.goals.sleep_minutes || null,
  };
}

/** The three scores of the latest day the twin has a log for, or null while it has none. */
export function todayScores(state: DeviceState): DailyScores | null {
  const days = daysFromState(state);
  return days.length ? dailyScores(days, profileFromState(state)) : null;
}

/** The scores as of the k-th logged day (0 = the oldest), with only the days up to it as history: the
 *  "replay the week" view. Null when there is no such day. */
export function scoresUpTo(state: DeviceState, k: number): DailyScores | null {
  const days = daysFromState(state);
  return k >= 0 && k < days.length ? dailyScores(days.slice(0, k + 1), profileFromState(state)) : null;
}

// --- the 7-day series of the sparklines (null = no value that day)

export type Series = (number | null)[];

/** Steps per day for the last 7 days ending today. */
export function stepSeries(state: DeviceState): Series {
  const today = state.today();
  return Array.from({ length: SPARK_DAYS }, (_, i) => {
    const slots = state.step_days.get(today - (SPARK_DAYS - 1) + i);
    return slots ? slots.reduce((n, s) => n + s.steps, 0) : null;
  });
}

function lastWeek<T>(days: DayInput[], pick: (d: DayInput) => T | null): (T | null)[] {
  const out = days.slice(-SPARK_DAYS).map(pick);
  return [...Array<null>(SPARK_DAYS - out.length).fill(null), ...out];
}

/** The night's resting heart rate (an estimate, see restingHr) for the last 7 days. */
export function restingHrSeries(days: DayInput[]): Series {
  return lastWeek(days, (d) => (d.resting_hr === null ? null : Math.round(d.resting_hr)));
}

/** Minutes asleep (deep + light + rem) of the night that ended each of the last 7 days. */
export function sleepSeries(days: DayInput[]): Series {
  return lastWeek(days, (d) => (d.sleep ? d.sleep.deep_min + d.sleep.light_min + d.sleep.rem_min : null));
}
