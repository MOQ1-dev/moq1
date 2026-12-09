// Workouts: heart-rate zones, the running tally, and the controller that holds the live heart-rate
// measurement while a workout runs.
//
// Zones are percentages of a maximum heart rate (an assumption set in brand.json, not medical
// advice): zone 1 starts at 50 percent, then 60, 70, 80 and 90. Below 50 percent is "zone 0".

import { Emitter, type Unsubscribe } from "./emitter";
import { errorParam } from "./errors";
import { t, tm, msg, type Key, type Message } from "./i18n";
import type { ActivitySample, LiveHub, LiveSample } from "./live";
import { LIVE_ERROR, MEASURE } from "./names";
import type { Session } from "./session";

/** Lower bound of zones 1 to 5, as a percentage of the maximum heart rate. */
export const ZONE_LOWER_PERCENT = [50, 60, 70, 80, 90] as const;
const ZONE_NAME_KEYS = ["zone.0", "zone.1", "zone.2", "zone.3", "zone.4", "zone.5"] as const satisfies readonly Key[];
const ZONE_HINT_KEYS = ["zoneHint.0", "zoneHint.1", "zoneHint.2", "zoneHint.3", "zoneHint.4", "zoneHint.5"] as const satisfies readonly Key[];

/** "Zone 3" for 3, "Below zone 1" for 0, in the current language. */
export function zoneName(zone: number): string {
  return t(ZONE_NAME_KEYS[zone] ?? "zone.0");
}

/** "moderate" for 3, in the current language. */
export function zoneHint(zone: number): string {
  return t(ZONE_HINT_KEYS[zone] ?? "zoneHint.0");
}

/** How many zones there are, 0 (below zone 1) to 5. */
export const ZONE_COUNT = ZONE_NAME_KEYS.length;

/** Readings further apart than this are not joined into time in a zone (a pause or a gap). */
export const MAX_SAMPLE_STEP_MS = 10_000;

/** 0 (below zone 1) to 5. */
export function zoneOf(heartRate: number, maxHr: number): number {
  let zone = 0;
  ZONE_LOWER_PERCENT.forEach((_, i) => {
    if (heartRate >= zoneLowerBound(i + 1, maxHr)) zone = i + 1;
  });
  return zone;
}

/** Lowest heart rate (whole bpm) of zone 1 to 5: the single source for classifying and displaying. */
function zoneLowerBound(zone: number, maxHr: number): number {
  return Math.round((maxHr * (ZONE_LOWER_PERCENT[zone - 1] ?? 0)) / 100);
}

/** The heart-rate range of a zone for a maximum, for display ("133-151"). */
export function zoneRange(zone: number, maxHr: number): string {
  if (zone === 0) return t("zone.below", { limit: zoneLowerBound(1, maxHr) });
  const low = zoneLowerBound(zone, maxHr);
  const high = zone === 5 ? maxHr : zoneLowerBound(zone + 1, maxHr) - 1;
  return `${low}-${high}`;
}

export interface Gap {
  from: number;
  to?: number;
}

export interface WorkoutSummary {
  startedAt: number;
  endedAt: number;
  /** Wall-clock length, gaps included. */
  durationMs: number;
  /** Length without the gaps. */
  activeMs: number;
  avgHr: number | null;
  maxHrSeen: number | null;
  samples: number;
  /** Time in zones 0 to 5. */
  zoneMs: number[];
  /** Steps counted from the device's live activity reports, or null when none arrived. */
  steps: number | null;
  gaps: { from: number; to: number }[];
  /** The maximum heart rate the zones were computed from. */
  maxHr: number;
}

/** The tally of one workout. Pure: every method takes the time it happened. */
export class WorkoutRun {
  readonly zoneMs = [0, 0, 0, 0, 0, 0];
  readonly gaps: Gap[] = [];
  private sum = 0;
  private count = 0;
  private peak = 0;
  private previous: { at: number; zone: number } | null = null;
  private stepsFirst: number | null;
  private stepsLast: number | null;
  latest: { hr: number; zone: number; at: number } | null = null;

  constructor(
    readonly startedAt: number,
    readonly maxHr: number,
    stepsAtStart?: number,
  ) {
    this.stepsFirst = stepsAtStart ?? null;
    this.stepsLast = stepsAtStart ?? null;
  }

  /** A heart-rate reading. Time since the previous reading counts towards the previous zone,
   *  unless it was longer than MAX_SAMPLE_STEP_MS or fell in a gap. */
  addReading(heartRate: number, at: number): void {
    const zone = zoneOf(heartRate, this.maxHr);
    if (this.previous) {
      const step = at - this.previous.at;
      if (step > 0 && step <= MAX_SAMPLE_STEP_MS && !this.gapBetween(this.previous.at, at)) {
        this.zoneMs[this.previous.zone] = (this.zoneMs[this.previous.zone] ?? 0) + step;
      }
    }
    this.previous = { at, zone };
    this.sum += heartRate;
    this.count += 1;
    this.peak = Math.max(this.peak, heartRate);
    this.latest = { hr: heartRate, zone, at };
  }

  /** The link dropped (`up` false) or came back. */
  link(up: boolean, at: number): void {
    const open = this.gaps.at(-1);
    if (!up && (!open || open.to !== undefined)) this.gaps.push({ from: at });
    else if (up && open && open.to === undefined) open.to = at;
  }

  gapOpen(): boolean {
    const last = this.gaps.at(-1);
    return last !== undefined && last.to === undefined;
  }

  /** A live activity report (day totals). The first one after the start is the baseline when none
   *  was known at the start. */
  addActivity(steps: number): void {
    if (this.stepsFirst === null) this.stepsFirst = steps;
    this.stepsLast = steps;
  }

  summary(endedAt: number): WorkoutSummary {
    const gaps = this.gaps.map((g) => ({ from: g.from, to: g.to ?? endedAt }));
    const gapMs = gaps.reduce((total, g) => total + Math.max(0, g.to - g.from), 0);
    const durationMs = Math.max(0, endedAt - this.startedAt);
    return {
      startedAt: this.startedAt,
      endedAt,
      durationMs,
      activeMs: Math.max(0, durationMs - gapMs),
      avgHr: this.count > 0 ? Math.round(this.sum / this.count) : null,
      maxHrSeen: this.count > 0 ? this.peak : null,
      samples: this.count,
      zoneMs: [...this.zoneMs],
      steps:
        this.stepsFirst !== null && this.stepsLast !== null ? Math.max(0, this.stepsLast - this.stepsFirst) : null,
      gaps,
      maxHr: this.maxHr,
    };
  }

  private gapBetween(from: number, to: number): boolean {
    return this.gaps.some((g) => g.from < to && (g.to ?? Number.POSITIVE_INFINITY) > from);
  }
}

// --- controller

export type WorkoutState = "idle" | "running" | "finished";

export interface WorkoutView {
  state: WorkoutState;
  elapsedMs: number;
  hr: number | null;
  zone: number | null;
  gapOpen: boolean;
  /** Not worn or another reading error, while running. */
  warning: string | null;
}

interface Events {
  update: WorkoutView;
  finished: WorkoutSummary;
}

/** What the controller needs from the live hub and the session (so it can be tested alone). */
export interface WorkoutDeps {
  hub: Pick<LiveHub, "acquire" | "release" | "on" | "activity">;
  session: Pick<Session, "on"> & Partial<Pick<Session, "isLinkUp">>;
  /** Called with the finished summary (to save it). */
  save(summary: WorkoutSummary): void;
  maxHr: number;
  now?: () => number;
  tickMs?: number;
}

export const WORKOUT_OWNER = "workout";

export class WorkoutController {
  private readonly events = new Emitter<Events>();
  private run: WorkoutRun | null = null;
  private state: WorkoutState = "idle";
  private result: WorkoutSummary | null = null;
  private warning: Message | null = null;
  private subs: Unsubscribe[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;

  constructor(private readonly deps: WorkoutDeps) {
    this.now = deps.now ?? (() => Date.now());
  }

  on<K extends keyof Events>(event: K, handler: (value: Events[K]) => void): Unsubscribe {
    return this.events.on(event, handler);
  }

  view(): WorkoutView {
    const run = this.run;
    return {
      state: this.state,
      elapsedMs: run ? Math.max(0, (this.result?.endedAt ?? this.now()) - run.startedAt) : 0,
      hr: run?.latest?.hr ?? null,
      zone: run?.latest?.zone ?? null,
      gapOpen: run?.gapOpen() ?? false,
      warning: this.warning ? tm(this.warning) : null,
    };
  }

  summary(): WorkoutSummary | null {
    return this.result;
  }

  /** Time in zones 0 to 5 so far. */
  liveZones(): number[] {
    return this.run ? [...this.run.zoneMs] : [0, 0, 0, 0, 0, 0];
  }

  /** Start a workout. A workout wins over an on-demand measurement that is running. */
  async start(): Promise<void> {
    if (this.state === "running") return;
    const { hub, session } = this.deps;
    this.result = null;
    this.warning = null;
    this.run = new WorkoutRun(this.now(), this.deps.maxHr, hub.activity()?.steps);
    this.state = "running";
    const run = this.run;
    // started while the link is down: the time until it comes back is a gap, not active time
    if (session.isLinkUp?.() === false) run.link(false, run.startedAt);
    this.subs = [
      hub.on("reading", (s: LiveSample) => {
        if (s.measurement !== MEASURE.heartRate) return;
        if (s.error !== LIVE_ERROR.ok) {
          this.warning = s.error === LIVE_ERROR.notWorn ? msg("workout.warnNotWorn") : msg("workout.warnReadError", { error: String(s.error) });
        } else if (s.value > 0) {
          this.warning = null;
          run.addReading(s.value, s.at);
        }
        this.emitUpdate();
      }),
      hub.on("activity", (a: ActivitySample) => run.addActivity(a.steps)),
      session.on("link", ({ up }) => {
        run.link(up, this.now());
        this.emitUpdate();
      }),
    ];
    this.timer = setInterval(() => this.emitUpdate(), this.deps.tickMs ?? 1000);
    this.emitUpdate();
    try {
      await hub.acquire(MEASURE.heartRate, WORKOUT_OWNER, { priority: true });
    } catch (err) {
      this.warning = msg("workout.warnStartFailed", { message: errorParam(err) });
      this.emitUpdate();
    }
  }

  /** End the workout, save it and return its summary. */
  async stop(): Promise<WorkoutSummary | null> {
    const summary = this.finish();
    if (summary) await this.deps.hub.release(WORKOUT_OWNER);
    return summary;
  }

  /** End a running workout without waiting for the band (the session is going away). */
  dispose(): void {
    if (this.finish()) void this.deps.hub.release(WORKOUT_OWNER).catch(() => undefined);
    this.events.clear();
  }

  private finish(): WorkoutSummary | null {
    const run = this.run;
    if (this.state !== "running" || !run) return null;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    for (const off of this.subs.splice(0)) off();
    const summary = run.summary(this.now());
    this.result = summary;
    this.state = "finished";
    this.warning = null;
    this.deps.save(summary);
    this.events.emit("finished", summary);
    this.emitUpdate();
    return summary;
  }

  /** Back to idle after a summary was read. */
  reset(): void {
    if (this.state === "finished") {
      this.state = "idle";
      this.run = null;
      this.result = null;
      this.emitUpdate();
    }
  }

  private emitUpdate(): void {
    this.events.emit("update", this.view());
  }
}
