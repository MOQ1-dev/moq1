// From device history to the daily inputs of the scores (DayInput, see scores.ts).
//
// Hand-written port of twin/analytics/from_history.py: the same rules, so an app that reads the
// decoded history answers gets the inputs the twin's own scores use (docs/scores.md, "from history
// to inputs"):
//
// - sleep: the night that ended on that date (sleep_history), minutes per stage summed; awake
//   spells are awake_min.
// - night HRV: the mean of the non-zero HRV log values (hrv_history, every 30 min) between 00:00
//   and 07:00.
// - resting HR: the mean of the 3 lowest non-zero heart-rate log values (heart_rate_history, every
//   5 min) between 00:00 and 07:00. A simple, stated approximation of a resting heart rate.
// - hr: the whole heart-rate log of the day, 0 = no reading.
//
// These are approximations: the devices give a log value every few minutes, not beat-to-beat data.
// Plain arithmetic in the order of the reference, so the results agree with it to the last digit.

import type { DayInput, SleepNight } from "./scores";

/** The night ends at 07:00 (minutes after midnight). */
export const NIGHT_END_MIN = 7 * 60;
/** Minutes between two values of the heart-rate log (the spec's header says 5). */
export const HR_SLOT_MINUTES = 5;
/** Minutes between two values of the HRV log (the spec's header says 30). */
export const HRV_SLOT_MINUTES = 30;

function mean(xs: number[]): number {
  let total = 0;
  for (const x of xs) total += x;
  return total / xs.length;
}

/** The mean of the positive values logged between 00:00 and 07:00, or null when there is none. */
export function nightHrv(values: readonly number[], slotMinutes: number = HRV_SLOT_MINUTES): number | null {
  const night = values.slice(0, Math.floor(NIGHT_END_MIN / slotMinutes)).filter((v) => v > 0);
  return night.length > 0 ? mean(night) : null;
}

/** The mean of the 3 lowest positive values logged between 00:00 and 07:00, or null. */
export function restingHr(values: readonly number[], slotMinutes: number = HR_SLOT_MINUTES): number | null {
  const night = values
    .slice(0, Math.floor(NIGHT_END_MIN / slotMinutes))
    .filter((v) => v > 0)
    .sort((a, b) => a - b)
    .slice(0, 3);
  return night.length > 0 ? mean(night) : null;
}

/** Minutes per stage of a night, from `[stage name, minutes]` pairs. A stage the spec does not name
 *  (it arrives as a number) is left out. Null when there is no asleep time (deep + light + REM). */
export function sleepInput(stages: ReadonlyArray<readonly [string, number]>): SleepNight | null {
  const out: SleepNight = { deep_min: 0, light_min: 0, rem_min: 0, awake_min: 0 };
  for (const [name, minutes] of stages) {
    const key = `${name}_min`;
    if (key === "deep_min" || key === "light_min" || key === "rem_min" || key === "awake_min") out[key] += minutes;
  }
  return out.deep_min + out.light_min + out.rem_min > 0 ? out : null;
}

export interface DayInputSource {
  /** The day, as YYYY-MM-DD. */
  date: string;
  /** The stages of the night that ended on this day; none or null when there is no night. */
  sleepStages?: ReadonlyArray<readonly [string, number]> | null;
  /** The day's HRV log (every 30 min from midnight). */
  hrvValues?: readonly number[] | null;
  /** The day's heart-rate log (every `hrIntervalMin` minutes from midnight), 0 = no reading. */
  hrValues?: readonly number[] | null;
  /** Minutes between two heart-rate values (default 5). */
  hrIntervalMin?: number;
}

/** One DayInput from a day's decoded logs, ready for `dailyScores` (days oldest first). */
export function dayInput(source: DayInputSource): DayInput {
  const interval = source.hrIntervalMin ?? HR_SLOT_MINUTES;
  const hr = source.hrValues ? [...source.hrValues] : [];
  return {
    date: source.date,
    sleep: source.sleepStages ? sleepInput(source.sleepStages) : null,
    night_hrv: nightHrv(source.hrvValues ?? []),
    resting_hr: restingHr(source.hrValues ?? [], interval),
    hr,
    hr_interval_min: interval,
  };
}
