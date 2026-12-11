// Live measurements, shared by every module. The band runs one live measurement at a time, so one
// hub owns it: modules ask for a measurement under their own name (`acquire`) and give it back
// (`release`); the measurement runs while anyone holds it. The hub
// - sends the start and stop commands and, for heart rate, the periodic keep-alive,
// - starts the measurement again after the link comes back,
// - turns stream answers and device reports into readings and activity totals.

import { Emitter, type Unsubscribe } from "./emitter";
import { errorParam } from "./errors";
import { msg, type Message } from "./i18n";
import { ACTION, CMD, LIVE_ERROR, MEASURE, type Measurement } from "./names";
import { activityOf, liveOf, liveRequest, type ActivityReading } from "./readings";
import type { Session } from "./session";

export interface LiveSample {
  measurement: string;
  value: number;
  /** "ok", "not_worn", ... as named by the spec. */
  error: string | number;
  at: number;
}

export interface ActivitySample extends ActivityReading {
  at: number;
}

export interface ActiveMeasurement {
  measurement: Measurement;
  owners: string[];
}

export class LiveBusy extends Error {
  constructor(
    readonly running: string,
    readonly owners: string[],
  ) {
    super(`another live measurement is running (${running})`);
    this.name = "LiveBusy";
  }
}

interface Events {
  reading: LiveSample;
  activity: ActivitySample;
  active: ActiveMeasurement | null;
  /** A module lost its measurement to a higher-priority one (a workout). */
  preempted: { owner: string; by: string };
  error: Message;
}

export interface LiveOptions {
  keepaliveMs: number;
  now?: () => number;
  /** Wait before the one repeat of a start that was answered with an error flag. */
  retryDelayMs?: number;
  /** An error answer counts only this long after a start was sent. */
  retryWindowMs?: number;
}

/** Defaults of the retry: one error answer is tolerated at the start of a measurement. */
export const START_RETRY_DELAY_MS = 2000;
export const START_RETRY_WINDOW_MS = 5000;

export class LiveHub {
  private readonly events = new Emitter<Events>();
  private readonly latest = new Map<string, LiveSample>();
  private totals: ActivitySample | undefined;
  private current: { measurement: Measurement; owners: Set<string> } | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private keepalive: ReturnType<typeof setInterval> | null = null;
  private linkUp = true;
  private readonly offs: Unsubscribe[];
  private readonly now: () => number;
  /** When the start of the running measurement was sent, and whether it was already repeated. */
  private startedAt = 0;
  private retried = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly session: Pick<Session, "request" | "on" | "codec">,
    private readonly options: LiveOptions,
  ) {
    this.now = options.now ?? (() => Date.now());
    this.offs = [
      session.on("errorAnswer", (e) => this.onErrorAnswer(e.command)),
      session.on("stream", (d) => {
        const live = liveOf(d);
        if (!live) return;
        const sample: LiveSample = { ...live, at: this.now() };
        if (live.error === LIVE_ERROR.ok && live.value > 0) this.latest.set(live.measurement, sample);
        this.events.emit("reading", sample);
      }),
      session.on("report", (d) => {
        const activity = activityOf(d);
        if (!activity) return;
        this.totals = { ...activity, at: this.now() };
        this.events.emit("activity", this.totals);
      }),
      session.on("link", ({ up }) => this.onLink(up)),
    ];
  }

  on<K extends keyof Events>(event: K, handler: (value: Events[K]) => void): Unsubscribe {
    return this.events.on(event, handler);
  }

  /** The last non-empty reading of a measurement. */
  last(measurement: string): LiveSample | undefined {
    return this.latest.get(measurement);
  }

  /** The latest activity totals the device reported (day totals), if any. */
  activity(): ActivitySample | undefined {
    return this.totals;
  }

  active(): ActiveMeasurement | null {
    return this.current ? { measurement: this.current.measurement, owners: [...this.current.owners] } : null;
  }

  /** Hold a measurement under `owner`. Holding the one already running just adds the owner.
   *  Another measurement while one runs: throws LiveBusy, unless `priority` is set, in which
   *  case the running one is stopped and its owners are told (`preempted`). */
  acquire(measurement: Measurement, owner: string, options: { priority?: boolean } = {}): Promise<void> {
    return this.enqueue(async () => {
      const running = this.current;
      if (running && running.measurement !== measurement) {
        if (!options.priority) throw new LiveBusy(running.measurement, [...running.owners]);
        for (const other of running.owners) this.events.emit("preempted", { owner: other, by: owner });
        this.current = null;
        this.stopKeepalive();
        this.clearRetry();
        await this.stopDevice(running.measurement);
      }
      if (this.current) {
        this.current.owners.add(owner);
        this.emitActive();
        return;
      }
      this.current = { measurement, owners: new Set([owner]) };
      this.emitActive();
      await this.startDevice(measurement);
      this.syncKeepalive();
    });
  }

  /** Give the measurement back; it stops when nobody holds it any more. */
  release(owner: string): Promise<void> {
    return this.enqueue(async () => {
      const running = this.current;
      if (!running?.owners.delete(owner)) return;
      if (running.owners.size > 0) {
        this.emitActive();
        return;
      }
      this.current = null;
      this.stopKeepalive();
      this.clearRetry();
      this.emitActive();
      await this.stopDevice(running.measurement);
    });
  }

  dispose(): void {
    this.stopKeepalive();
    this.clearRetry();
    for (const off of this.offs.splice(0)) off();
    this.events.clear();
    this.current = null;
  }

  // --- internals

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.queue.then(job);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private emitActive(): void {
    this.events.emit("active", this.active());
  }

  /** An answer to the start (or to a keep-alive) with the error flag set, in the first seconds
   *  of a measurement: send the start once more after a short wait. Never more than once per
   *  start; a second error answer is ignored. */
  private onErrorAnswer(command: string | undefined): void {
    const running = this.current;
    if (!running || this.retried || this.retryTimer) return;
    if (command !== CMD.realtimeStart && command !== CMD.realtimeKeepalive) return;
    if (this.now() - this.startedAt > (this.options.retryWindowMs ?? START_RETRY_WINDOW_MS)) return;
    this.retried = true;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.enqueue(async () => {
        if (this.current !== running || !this.linkUp) return;
        await this.startDevice(running.measurement, true);
      });
    }, this.options.retryDelayMs ?? START_RETRY_DELAY_MS);
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private async startDevice(measurement: Measurement, isRetry = false): Promise<void> {
    if (!isRetry) {
      this.clearRetry();
      this.retried = false;
    }
    this.startedAt = this.now();
    try {
      await this.session.request(CMD.realtimeStart, liveRequest(measurement, ACTION.start));
    } catch (err) {
      // The link may be down; it is started again when the link returns.
      this.events.emit("error", msg("live.startFailed", { measurement, message: errorParam(err) }));
    }
  }

  private async stopDevice(measurement: Measurement): Promise<void> {
    try {
      await this.session.request(CMD.realtimeStop, { data_type: measurement });
    } catch {
      // nothing to stop on a link that is gone
    }
  }

  private onLink(up: boolean): void {
    this.linkUp = up;
    if (!up) {
      this.stopKeepalive();
      this.clearRetry();
      return;
    }
    const running = this.current;
    if (!running) return;
    void this.enqueue(async () => {
      if (this.current !== running) return;
      await this.startDevice(running.measurement);
      this.syncKeepalive();
    });
  }

  /** The keep-alive only applies to heart rate, and only while the link is up. */
  private syncKeepalive(): void {
    this.stopKeepalive();
    const running = this.current;
    if (!running || running.measurement !== MEASURE.heartRate || !this.linkUp) return;
    if (!this.session.codec.commands.has(CMD.realtimeKeepalive)) return;
    this.keepalive = setInterval(() => {
      this.session.request(CMD.realtimeKeepalive).catch(() => undefined);
    }, this.options.keepaliveMs);
  }

  private stopKeepalive(): void {
    if (this.keepalive) clearInterval(this.keepalive);
    this.keepalive = null;
  }
}
