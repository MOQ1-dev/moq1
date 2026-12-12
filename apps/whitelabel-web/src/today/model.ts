// What the Today screen knows about the last days: the decoded history logs of the device, kept in
// memory for the length of one connection (nothing is stored, nothing is sent anywhere). Reading
// goes through the session by command name; a failed read is kept as that source's state and shown
// on its card, never thrown. The pure parts (what a log means as a number) are exported for tests.

import type { Assembled, Decoded, FieldValues } from "@moq1/sdk";
import { dayInput, restingHr, type DayInput } from "@moq1/sdk";
import { errorParam } from "../errors";
import type { Param } from "../i18n";
import { CMD } from "../names";
import { sleepOf, type SleepNight } from "../readings";
import type { Session } from "../session";

export const WEEK = 7;
/** A 15-minute slot with at least this many steps counts as a minute-run of exercise: the app's
 *  own approximation (a brisk walk is about 100 steps a minute), an estimate and not from the spec. */
export const ACTIVE_SLOT_STEPS = 1000;
export const SLOT_MINUTES = 15;
const READ_TIMEOUT_MS = 8000;

export type SourceKey = "steps" | "heart" | "hrv" | "sleep" | "spo2" | "temperature";
export type SourceState = "idle" | "loading" | "ready" | "empty" | "error";
export interface SourceStatus {
  state: SourceState;
  /** The error, as the app words it (a message key or the text that came with it). */
  error?: Param;
}

export interface StepsDay {
  steps: number;
  /** Metres. */
  distanceM: number;
  /** As the band reports it: the unit is not settled in the spec. */
  calories: number;
  /** 15-minute slots with at least ACTIVE_SLOT_STEPS steps. */
  activeSlots: number;
}
export interface HrDay {
  values: number[];
  intervalMin: number;
}
export interface Spo2Day {
  /** Every positive value of the day; min and max are not told apart (the spec leaves their order open). */
  values: number[];
}
export interface TempDay {
  /** Degrees; null for an empty slot. */
  values: (number | null)[];
  intervalMin: number;
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

// --- what the logs mean (pure)

export function stepsOf(a: Assembled): StepsDay | null {
  if (a.noData) return null;
  const slots = a.byKind.slot ?? [];
  if (slots.length === 0) return null;
  let steps = 0;
  let distanceM = 0;
  let calories = 0;
  let activeSlots = 0;
  for (const s of slots) {
    const n = num(s.steps);
    steps += n;
    distanceM += num(s.distance);
    calories += num(s.calories);
    if (n >= ACTIVE_SLOT_STEPS) activeSlots += 1;
  }
  return { steps, distanceM, calories, activeSlots };
}

export function exerciseMinutes(day: StepsDay | null | undefined): number | null {
  return day ? day.activeSlots * SLOT_MINUTES : null;
}

function numbers(v: unknown): number[] {
  return Array.isArray(v) ? v.filter((x): x is number => typeof x === "number" && Number.isFinite(x)) : [];
}

export function hrOf(a: Assembled): HrDay | null {
  if (a.noData) return null;
  const values = numbers(a.merged.values);
  const header = a.byKind.header?.[0];
  const interval = header ? num(header.interval) : 0;
  return values.length > 0 ? { values, intervalMin: interval > 0 ? interval : 5 } : null;
}

export function hrvOf(a: Assembled): number[] | null {
  if (a.noData) return null;
  const values = numbers(a.merged.values);
  return values.length > 0 ? values : null;
}

/** The SpO2 log by day: `daysAgo -> values`. */
export function spo2Of(d: Decoded): Map<number, Spo2Day> {
  const out = new Map<number, Spo2Day>();
  const blocks = Array.isArray(d.fields.blocks) ? d.fields.blocks : [];
  for (const raw of blocks) {
    const block = (typeof raw === "object" && raw !== null ? raw : {}) as FieldValues;
    const hours = Array.isArray(block.hours) ? block.hours : [];
    const values: number[] = [];
    for (const hour of hours) {
      const pair = (typeof hour === "object" && hour !== null ? hour : {}) as FieldValues;
      for (const v of [pair.min, pair.max]) if (typeof v === "number" && v > 0 && v <= 100) values.push(v);
    }
    out.set(num(block.days_ago), { values });
  }
  return out;
}

/** The temperature log as the spec's description reads it (unverified): a raw byte of 0 to 128 is
 *  raw / 10 + 32 degrees, a higher one means that many empty slots, less 128. */
export function temperatureOf(d: Decoded): TempDay | null {
  const raw = d.fields.samples;
  const bytes: number[] = raw instanceof Uint8Array ? [...raw] : numbers(raw);
  const values: (number | null)[] = [];
  for (const b of bytes) {
    if (b <= 128) values.push(b / 10 + 32);
    else for (let i = 0; i < b - 128; i += 1) values.push(null);
  }
  if (!values.some((v) => v !== null)) return null;
  const interval = num(d.fields.interval);
  return { values, intervalMin: interval > 0 ? interval : 30 };
}

export function mean(values: readonly number[]): number | null {
  return values.length === 0 ? null : values.reduce((a, b) => a + b, 0) / values.length;
}

/** Local date as YYYY-MM-DD, `daysAgo` days before `now`. */
export function dateOf(now: Date, daysAgo: number): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The `day_start` of heart_rate_history for a day: that day's local midnight written as if it
 *  were UTC (the spec's description of the field). */
export function dayStartOf(now: Date, daysAgo: number): number {
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo) / 1000);
}

// --- the data

export class TodayData {
  readonly steps = new Map<number, StepsDay | null>();
  readonly heart = new Map<number, HrDay | null>();
  readonly hrv = new Map<number, number[] | null>();
  readonly spo2 = new Map<number, Spo2Day>();
  readonly temperature = new Map<number, TempDay | null>();
  nights: SleepNight[] = [];
  readonly status: Record<SourceKey, SourceStatus> = {
    steps: { state: "idle" },
    heart: { state: "idle" },
    hrv: { state: "idle" },
    sleep: { state: "idle" },
    spo2: { state: "idle" },
    temperature: { state: "idle" },
  };
  /** When the reading started, so days are dated from the same moment. */
  readAt = new Date();
  private readonly listeners = new Set<() => void>();
  private run = 0;

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notify(): void {
    for (const cb of [...this.listeners]) cb();
  }

  /** Stop reading: the request in flight finishes, its answer is dropped, and what was not read
   *  stays `idle` so the next `read` carries on from there. */
  cancel(): void {
    this.run += 1;
    for (const key of Object.keys(this.status) as SourceKey[]) {
      if (this.status[key].state === "loading") this.status[key] = { state: "idle" };
    }
  }

  /** Is any source still to be read? */
  pending(sources: readonly SourceKey[]): boolean {
    return sources.some((s) => this.status[s].state === "idle" || this.status[s].state === "loading");
  }

  /** Forget everything read (the "read again" button). */
  reset(): void {
    this.run += 1;
    this.steps.clear();
    this.heart.clear();
    this.hrv.clear();
    this.spo2.clear();
    this.temperature.clear();
    this.nights = [];
    for (const key of Object.keys(this.status) as SourceKey[]) this.status[key] = { state: "idle" };
    this.notify();
  }

  /** Read the sources that are still `idle`, one command at a time, newest day first. A failed
   *  command ends that source with its error; the others carry on. Never throws. */
  async read(session: Session, sources: readonly SourceKey[], now: Date = new Date()): Promise<void> {
    const run = ++this.run;
    this.readAt = now;
    for (const source of sources) {
      if (run !== this.run) return;
      if (this.status[source].state !== "idle") continue;
      this.status[source] = { state: "loading" };
      this.notify();
      try {
        const got = await this.readSource(session, source, now, () => run === this.run);
        if (run !== this.run) return;
        this.status[source] = { state: got ? "ready" : "empty" };
      } catch (err) {
        if (run !== this.run) return;
        this.status[source] = { state: "error", error: errorParam(err) };
      }
      this.notify();
    }
  }

  /** True when the source gave at least one value. */
  private async readSource(session: Session, source: SourceKey, now: Date, alive: () => boolean): Promise<boolean> {
    const opts = { timeoutMs: READ_TIMEOUT_MS };
    let any = false;
    switch (source) {
      case "steps":
        for (let d = 0; d < WEEK && alive(); d += 1) {
          const day = stepsOf(await session.requestAssembled(CMD.stepsHistory, { day_offset: d }, opts));
          this.steps.set(d, day);
          any = any || day !== null;
        }
        return any;
      case "heart":
        for (let d = 0; d < WEEK && alive(); d += 1) {
          const day = hrOf(await session.requestAssembled(CMD.heartRateHistory, { day_start: dayStartOf(now, d) }, opts));
          this.heart.set(d, day);
          any = any || day !== null;
        }
        return any;
      case "hrv":
        for (let d = 0; d < WEEK && alive(); d += 1) {
          const day = hrvOf(await session.requestAssembled(CMD.hrvHistory, { day_offset: d }, opts));
          this.hrv.set(d, day);
          any = any || day !== null;
        }
        return any;
      case "sleep": {
        const answer = await session.request(CMD.sleepHistory, {}, opts);
        this.nights = answer ? sleepOf(answer) : [];
        return this.nights.length > 0;
      }
      case "spo2": {
        const answer = await session.request(CMD.spo2History, {}, opts);
        this.spo2.clear();
        if (answer) for (const [d, day] of spo2Of(answer)) this.spo2.set(d, day);
        return [...this.spo2.values()].some((d) => d.values.length > 0);
      }
      case "temperature":
        for (let d = 0; d < WEEK && alive(); d += 1) {
          const answer = await session.request(CMD.temperatureHistory, { day_offset: d }, opts);
          const day = answer ? temperatureOf(answer) : null;
          this.temperature.set(d, day);
          any = any || day !== null;
        }
        return any;
    }
  }

  // --- the week as numbers (index 0 is the oldest of the seven days, the last one is today)

  /** One value per day, oldest first; null where nothing was read. */
  week(of: (daysAgo: number) => number | null): (number | null)[] {
    return Array.from({ length: WEEK }, (_, i) => of(WEEK - 1 - i));
  }

  stepsWeek(): (number | null)[] {
    return this.week((d) => this.steps.get(d)?.steps ?? null);
  }

  nightOf(daysAgo: number): SleepNight | undefined {
    return this.nights.find((n) => n.daysAgo === daysAgo);
  }

  /** Minutes asleep (deep, light and REM) of the night that ended `daysAgo` days ago. */
  asleepMinutes(daysAgo: number): number | null {
    const night = this.nightOf(daysAgo);
    if (!night) return null;
    const asleep = night.stages.filter((s) => s.stage === "deep" || s.stage === "light" || s.stage === "rem").reduce((a, s) => a + s.minutes, 0);
    return asleep > 0 ? asleep : null;
  }

  restingHrOf(daysAgo: number): number | null {
    const day = this.heart.get(daysAgo);
    return day ? restingHr(day.values, day.intervalMin) : null;
  }

  spo2Mean(daysAgo: number): number | null {
    return mean(this.spo2.get(daysAgo)?.values ?? []);
  }

  temperatureMean(daysAgo: number): number | null {
    const v = this.temperature.get(daysAgo)?.values.filter((x): x is number => x !== null) ?? [];
    return mean(v);
  }

  /** Which day the scores are for, as days ago: the latest day that has a night of sleep (a day
   *  with no night would only give "no sleep"), or today when none has. */
  scoreDaysAgo(): number {
    for (let d = 0; d < WEEK; d += 1) if (this.asleepMinutes(d) !== null) return d;
    return 0;
  }

  /** The days the scores are worked out from, oldest first: sleep, night HRV, resting heart rate
   *  and the heart-rate log of each of the last seven days. */
  dayInputs(): DayInput[] {
    return Array.from({ length: WEEK }, (_, i) => {
      const daysAgo = WEEK - 1 - i;
      const night = this.nightOf(daysAgo);
      const hr = this.heart.get(daysAgo);
      return dayInput({
        date: dateOf(this.readAt, daysAgo),
        sleepStages: night ? night.stages.map((s) => [String(s.stage), s.minutes] as const) : null,
        hrvValues: this.hrv.get(daysAgo) ?? null,
        hrValues: hr?.values ?? null,
        ...(hr ? { hrIntervalMin: hr.intervalMin } : {}),
      });
    });
  }
}
