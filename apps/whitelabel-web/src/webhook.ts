// The webhook: when a workout finishes or sleep data is synced, POST one JSON payload
// (schema "moq1.session.v1", documented in integrations/README.md) to the URL in brand.json.
//
// Delivery is best effort and never blocks the app: the request has a 10 second timeout, a failure
// goes to the outbox (outbox.ts) and is retried with backoff on the next event, at app start, or
// when the user presses "retry now". The payload holds wellness numbers and times only.
// brand.json is public: never put a secret or a token in the URL.

import type { WebhookConfig, WebhookEvent } from "./brand";
import type { DeliveryResult, Outbox } from "./outbox";
import type { SleepNight } from "./readings";
import { SESSION_SCHEMA, sleepRecord, workoutRecord, type SleepRecord, type WorkoutRecord } from "./records";
import type { WorkoutSummary } from "./workout";

export const WEBHOOK_TIMEOUT_MS = 10_000;

/** The error text of a delivery that got no answer in time, and the pattern the Integrations tab
 *  uses to recognise it (to show it translated). Keep the two together. */
export const noAnswerText = (seconds: number): string => `no answer within ${seconds} s`;
export const NO_ANSWER_PATTERN = /^no answer within (\d+(?:\.\d+)?) s$/;
/** Queued deliveries tried in one flush pass. */
export const MAX_FLUSH_PER_PASS = 5;

export interface DeviceInfo {
  /** The device spec id when known, otherwise null. Never an address. */
  id: string | null;
  platform: string;
}

export interface SessionPayload {
  schema: typeof SESSION_SCHEMA;
  event: WebhookEvent;
  /** Stable across retries: receivers can use it to drop duplicates. */
  id: string;
  sentAt: string;
  device: DeviceInfo;
  workout?: WorkoutRecord;
  sleep?: { nights: SleepRecord[] };
}

export function workoutPayload(summary: WorkoutSummary, device: DeviceInfo, now: number): SessionPayload {
  return {
    schema: SESSION_SCHEMA,
    event: "workout.finished",
    id: `workout.finished:${summary.startedAt}`,
    sentAt: new Date(now).toISOString(),
    device,
    workout: workoutRecord(summary),
  };
}

export function sleepPayload(nights: readonly SleepNight[], device: DeviceInfo, readAt: Date, now: number): SessionPayload {
  return {
    schema: SESSION_SCHEMA,
    event: "sleep.synced",
    id: `sleep.synced:${now}`,
    sentAt: new Date(now).toISOString(),
    device,
    sleep: { nights: nights.map((n) => sleepRecord(n, readAt)) },
  };
}

type FetchLike = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number }>;

export interface WebhookOptions {
  config?: WebhookConfig;
  outbox: Outbox;
  fetch?: FetchLike;
  now?: () => number;
  timeoutMs?: number;
  /** Is the user's consent to share given right now? Asked before every queue and every send.
   *  Without it nothing is ever queued or sent. */
  gate?: () => boolean;
}

export class WebhookClient {
  private readonly config?: WebhookConfig;
  /** Failed deliveries waiting for a retry. */
  readonly outbox: Outbox;
  private readonly send: FetchLike;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly gate: () => boolean;
  /** Deliveries run one at a time, in the order they were asked for. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(options: WebhookOptions) {
    this.config = options.config;
    this.outbox = options.outbox;
    this.outbox.scopeTo(options.config?.url ?? null);
    this.send = options.fetch ?? ((url, init) => fetch(url, init));
    this.now = options.now ?? (() => Date.now());
    this.timeoutMs = options.timeoutMs ?? WEBHOOK_TIMEOUT_MS;
    this.gate = options.gate ?? (() => false); // no gate, no sharing
  }

  /** May anything leave the device right now? (The user's consent, asked every time.) */
  get sharing(): boolean {
    return this.config !== undefined && this.gate();
  }

  /** Sharing was withdrawn: drop every queued delivery. Nothing more is sent. */
  clearQueue(): void {
    this.outbox.clearQueue();
  }

  get configured(): boolean {
    return this.config !== undefined;
  }

  /** Only the host of the URL (never the path or query), for display. */
  get host(): string | null {
    if (!this.config) return null;
    try {
      return new URL(this.config.url).host;
    } catch {
      return null;
    }
  }

  get events(): readonly WebhookEvent[] {
    return this.config?.events ?? [];
  }

  /** A workout ended. Resolves when delivery (or queuing) is done; never rejects. */
  workoutFinished(summary: WorkoutSummary, device: DeviceInfo): Promise<void> {
    if (!this.wants("workout.finished")) return Promise.resolve();
    return this.submit(workoutPayload(summary, device, this.now()));
  }

  /** Sleep nights were read and some are new or changed. */
  sleepSynced(nights: readonly SleepNight[], device: DeviceInfo, readAt: Date = new Date()): Promise<void> {
    if (!this.wants("sleep.synced") || nights.length === 0) return Promise.resolve();
    return this.submit(sleepPayload(nights, device, readAt, this.now()));
  }

  /** Try the queued deliveries whose backoff has passed (all of them when `force`). Only entries
   *  for the URL now configured are tried: another brand's queue is left alone. */
  flush(force = false): Promise<void> {
    return this.enqueue(() => this.flushNow(force));
  }

  private wants(event: WebhookEvent): boolean {
    return this.sharing && this.config !== undefined && this.config.events.includes(event);
  }

  private submit(payload: SessionPayload): Promise<void> {
    return this.enqueue(async () => {
      const config = this.config;
      if (!config || !this.gate()) return;
      const generation = this.outbox.generation;
      const result = await this.post(config.url, payload);
      // all data deleted while the request was out: write nothing, not even the result
      if (this.outbox.generation !== generation) return;
      // consent withdrawn while the request was out: do not queue it
      if (!result.ok && this.gate()) {
        this.outbox.add({ id: payload.id, url: config.url, payload, createdAt: this.now(), lastError: describe(result) }, this.now());
      }
      this.outbox.record(result);
      await this.flushNow(false, payload.id);
    });
  }

  private async flushNow(force: boolean, skipId?: string): Promise<void> {
    const config = this.config;
    if (!config || !this.gate()) return;
    // At most MAX_FLUSH_PER_PASS tries, so a long queue to a dead endpoint (10 s each) cannot hold
    // up the next event; the rest waits for the next pass.
    const batch = this.outbox
      .due(this.now(), force)
      .filter((i) => i.url === config.url && i.id !== skipId)
      .slice(0, MAX_FLUSH_PER_PASS);
    for (const item of batch) {
      if (!this.gate()) return; // withdrawn in the middle of a pass
      const generation = this.outbox.generation;
      const result = await this.post(item.url, item.payload);
      if (this.outbox.generation !== generation) return; // all data deleted meanwhile: write nothing
      if (result.ok) this.outbox.remove(item.id);
      else this.outbox.failed(item.id, describe(result), this.now());
      this.outbox.record(result);
    }
  }

  private enqueue(job: () => Promise<void>): Promise<void> {
    const next = this.chain.then(job, job).catch(() => undefined);
    this.chain = next;
    return next;
  }

  private async post(url: string, payload: unknown): Promise<DeliveryResult> {
    const event = typeof payload === "object" && payload !== null ? String((payload as { event?: unknown }).event) : "";
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await this.send(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      return response.ok ? { at: this.now(), ok: true, event, status: response.status } : { at: this.now(), ok: false, event, status: response.status };
    } catch (err) {
      const timedOut = controller.signal.aborted;
      return { at: this.now(), ok: false, event, error: timedOut ? noAnswerText(this.timeoutMs / 1000) : err instanceof Error ? err.message : String(err) };
    } finally {
      clearTimeout(timer);
    }
  }
}

function describe(result: DeliveryResult): string {
  return result.error ?? `HTTP ${result.status ?? "?"}`;
}
