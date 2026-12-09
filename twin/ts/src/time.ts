// Device wall time. The Python twin keeps naive local datetimes: the clock the app sets is stored
// as the wall-clock fields it sent, with no zone. Here a wall time is a number of milliseconds in
// which the UTC fields ARE the wall-clock fields ("naive milliseconds"), and every calculation
// uses UTC arithmetic only, so no time zone and no daylight-saving change can move a result.
//
// A calendar day is a day number: whole days since 1970-01-01 (Python's date.toordinal() minus
// the ordinal of that date).

import { floorDiv, pyMod } from "./py";

export const MS_PER_SECOND = 1000;
export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;

/** Day numbers of date.min (0001-01-01) and date.max (9999-12-31). */
export const MIN_DAY = -719162;
export const MAX_DAY = 2932896;

/** Day number of a civil date (proleptic Gregorian). */
export function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = floorDiv(y, 400);
  const yoe = y - era * 400;
  const doy = floorDiv(153 * (month + (month > 2 ? -3 : 9)) + 2, 5) + day - 1;
  const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy;
  return era * 146097 + doe - 719468;
}

/** Civil date of a day number. */
export function civilFromDays(days: number): { year: number; month: number; day: number } {
  const z = days + 719468;
  const era = floorDiv(z, 146097);
  const doe = z - era * 146097;
  const yoe = floorDiv(doe - floorDiv(doe, 1460) + floorDiv(doe, 36524) - floorDiv(doe, 146096), 365);
  const doy = doe - (365 * yoe + floorDiv(yoe, 4) - floorDiv(yoe, 100));
  const mp = floorDiv(5 * doy + 2, 153);
  const day = doy - floorDiv(153 * mp + 2, 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

function isLeap(year: number): boolean {
  return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
}

function daysInMonth(year: number, month: number): number {
  const lengths = [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return lengths[month - 1] as number;
}

/** What is wrong with a date and time, in the twin's own words (the same text as the Python
 *  twin's set_time check), or null. */
export function datetimeError(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): string | null {
  if (month < 1 || month > 12) return `month ${month} is not 1 to 12`;
  if (day < 1 || day > daysInMonth(year, month)) return `day ${day} is not in month ${month} of ${year}`;
  if (hour < 0 || hour > 23) return `hour ${hour} is not 0 to 23`;
  if (minute < 0 || minute > 59) return `minute ${minute} is not 0 to 59`;
  if (second < 0 || second > 59) return `second ${second} is not 0 to 59`;
  return null;
}

/** Naive milliseconds of a wall-clock time. */
export function naiveMs(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  millisecond = 0,
): number {
  return (
    daysFromCivil(year, month, day) * MS_PER_DAY +
    hour * MS_PER_HOUR +
    minute * MS_PER_MINUTE +
    second * MS_PER_SECOND +
    millisecond
  );
}

/** Day number of the day a time falls on (datetime.date()). */
export function dayOf(ms: number): number {
  return floorDiv(ms, MS_PER_DAY);
}

/** Milliseconds since midnight. */
export function msOfDay(ms: number): number {
  return pyMod(ms, MS_PER_DAY);
}

/** Minutes since midnight (hour * 60 + minute). */
export function minuteOfDay(ms: number): number {
  return floorDiv(msOfDay(ms), MS_PER_MINUTE);
}

/** The hour of the day, 0 to 23. */
export function hourOf(ms: number): number {
  return floorDiv(msOfDay(ms), MS_PER_HOUR);
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

/** datetime.isoformat(timespec="milliseconds"): 2026-03-14T10:37:21.050 */
export function isoMs(ms: number): string {
  const { year, month, day } = civilFromDays(dayOf(ms));
  const rest = msOfDay(ms);
  const hh = floorDiv(rest, MS_PER_HOUR);
  const mm = floorDiv(rest, MS_PER_MINUTE) % 60;
  const ss = floorDiv(rest, MS_PER_SECOND) % 60;
  return `${pad(year, 4)}-${pad(month, 2)}-${pad(day, 2)}T${pad(hh, 2)}:${pad(mm, 2)}:${pad(ss, 2)}.${pad(rest % 1000, 3)}`;
}

/** Parse "YYYY-MM-DDTHH:MM:SS[.mmm]" (no zone) into naive milliseconds. */
export function parseNaiveIso(text: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(text);
  if (!m) throw new Error(`not a naive ISO time: ${text}`);
  const [, y, mo, d, h, mi, s, frac] = m;
  return naiveMs(Number(y), Number(mo), Number(d), Number(h), Number(mi), Number(s), frac ? Number(frac.padEnd(3, "0")) : 0);
}

/** The host's local wall-clock time as naive milliseconds (what Python's datetime.now() is). */
export function hostNaiveNow(): number {
  return Date.now() - new Date().getTimezoneOffset() * MS_PER_MINUTE;
}
