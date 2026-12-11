// The real band, read through the SDK codec (the same protocol layer the twin's packets go through):
// - subscribes to every notify characteristic of the device spec, reassembles big-data messages,
// - runs the start-up reads (set the clock, battery, firmware and hardware texts),
// - starts a live heart-rate measurement and keeps it alive,
// - turns decoded packets into the plain values the page shows (and the studio preview may follow).
//
// Only spec names appear here (command, kind and field names, as in the white-label app's names.ts);
// the bytes come from the codec. One request at a time: the spec says a second command before the
// first answer fails. Nothing leaves the browser.

import type { Codec, Decoded, FieldValues, Reassembler } from "@moq1/sdk";
import type { Snapshot } from "@moq1/twin";
import type { Link } from "./link.ts";

export const CMD = {
  setTime: "set_time",
  battery: "battery",
  firmware: "firmware_version",
  hardware: "hardware_version",
  realtimeStart: "realtime_start",
  realtimeStop: "realtime_stop",
  realtimeKeepalive: "realtime_keepalive",
  report: "device_report",
  stepsHistory: "steps_history",
} as const;
const REPORT = { battery: "battery", liveActivity: "live_activity" } as const;
/** The packet kinds of the spec's steps_history answer. */
const STEPS_KIND = { noData: "no_data", header: "header", slot: "slot" } as const;
const HEART_RATE = "heart_rate";
const NOT_WORN = "not_worn";
/** One error answer to a start is tolerated: repeat the start once after this wait. */
const START_RETRY_DELAY_MS = 2000;
/** An error answer counts only this long after a start was sent. */
const START_RETRY_WINDOW_MS = 5000;

/** What the page knows about the real band. `null` = not read yet. */
export interface RealValues {
  link_up: boolean;
  /** bpm; 0 = no reading yet (the band is still measuring, or not worn). */
  heart_rate: number;
  /** false once the band says it is not worn; null until a live answer came. */
  worn: boolean | null;
  steps: number | null;
  calories: number | null;
  distance: number | null;
  battery: number | null;
  charging: boolean;
  /** Only that the text was read and the version number in it: the text itself holds the maker's
   *  model code and is never kept. */
  firmware: TextRead | null;
  hardware: TextRead | null;
}

/** A device-information text that was read: just its version number, when it has one. */
export interface TextRead {
  version: string | null;
}

/** The version number in a device-information text ("2.00.37" in "XX99_V2.00.37_240101"), and
 *  nothing else of it. Only a number after a "v" marker counts (the last one), so a dotted model code
 *  such as "XX1.2" is never taken for a version; with no marker there is no version. */
export function textRead(text: string): TextRead {
  const found = [...text.matchAll(/[vV](\d+(?:\.\d+)+)/g)];
  return { version: found.at(-1)?.[1] ?? null };
}

/** The values the studio preview lays over the twin's snapshot (only what the band has told). */
export function liveOverlay(v: RealValues): Partial<Snapshot> {
  const o: Partial<Snapshot> = { link_up: v.link_up, heart_rate: v.heart_rate, charging: v.charging };
  if (v.worn !== null) o.worn = v.worn;
  if (v.battery !== null) o.battery = v.battery;
  if (v.steps !== null) o.steps = v.steps;
  if (v.calories !== null) o.calories = v.calories;
  if (v.distance !== null) o.distance = v.distance;
  return o;
}

export function emptyValues(): RealValues {
  return {
    link_up: false,
    heart_rate: 0,
    worn: null,
    steps: null,
    calories: null,
    distance: null,
    battery: null,
    charging: false,
    firmware: null,
    hardware: null,
  };
}

export interface ClientOptions {
  /** Milliseconds between heart-rate keep-alives (the app's default is 10 s). */
  keepaliveMs?: number;
  /** How long to wait for one answer. */
  answerMs?: number;
  /** Tries to reopen the GATT link after a drop, before giving up. */
  retries?: number;
  /** Clock for the set_time request (tests pin it). */
  now?: () => Date;
  /** Read today's activity once at start-up (default true). The studio preview's own link to the
   *  twin turns it off: the twin's live reports already carry its steps. */
  readToday?: boolean;
}

export type ClientEvent =
  | { type: "values"; values: RealValues }
  | { type: "packet"; decoded: Decoded }
  | { type: "note"; text: string }
  | { type: "down"; reason: string; final: boolean };

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** The set_time request for a wall-clock time (local time, as the white-label app sends it). */
export function clockValues(now: Date): FieldValues {
  return {
    year: now.getFullYear() - 2000,
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
    second: now.getSeconds(),
  };
}

/** What one decoded packet says about the band (pure; the tests feed it twin packets). */
export function applyPacket(values: RealValues, d: Decoded): RealValues {
  const next = { ...values };
  const isBattery = d.command === CMD.battery || (d.command === CMD.report && d.kind === REPORT.battery);
  if (isBattery && typeof d.fields.level === "number") {
    next.battery = d.fields.level;
    next.charging = d.fields.charging === true;
  }
  if (d.command === CMD.realtimeStart && d.fields.data_type === HEART_RATE) {
    const err = d.fields.error_code;
    next.worn = err !== NOT_WORN;
    const v = num(d.fields.value);
    next.heart_rate = next.worn && v !== null && v > 0 ? v : 0;
  }
  if (d.command === CMD.report && d.kind === REPORT.liveActivity) {
    next.steps = num(d.fields.steps);
    next.calories = num(d.fields.calories);
    next.distance = num(d.fields.distance);
  }
  return next;
}

/** Today's totals, summed from the slots of a steps_history answer for day 0. */
export interface TodayTotals {
  steps: number;
  calories: number;
  distance: number;
}

/** Fold one decoded steps_history packet into the running totals. `done` is set when the answer is
 *  complete: its last slot arrived, or the device said it has no data (then today is zero). Packets of
 *  other commands change nothing. Pure: the tests feed it twin packets. */
export function foldToday(acc: TodayTotals | null, d: Decoded): { acc: TodayTotals | null; done: TodayTotals | null } {
  if (d.command !== CMD.stepsHistory) return { acc, done: null };
  if (d.kind === STEPS_KIND.noData) return { acc: null, done: { steps: 0, calories: 0, distance: 0 } };
  if (d.kind === STEPS_KIND.header) return { acc: { steps: 0, calories: 0, distance: 0 }, done: null };
  if (d.kind !== STEPS_KIND.slot) return { acc, done: null };
  const next = { ...(acc ?? { steps: 0, calories: 0, distance: 0 }) };
  next.steps += num(d.fields.steps) ?? 0;
  next.calories += num(d.fields.calories) ?? 0;
  next.distance += num(d.fields.distance) ?? 0;
  const index = num(d.fields.packet_index);
  const count = num(d.fields.packet_count);
  const last = index !== null && count !== null && index >= count - 1;
  return last ? { acc: null, done: next } : { acc: next, done: null };
}

interface Waiting {
  command: string;
  resolve: (d: Decoded | undefined) => void;
  timer: ReturnType<typeof setTimeout>;
}

export class RealBandClient {
  private values: RealValues = emptyValues();
  private today: TodayTotals | null = null;
  private readonly listeners = new Set<(ev: ClientEvent) => void>();
  private readonly reassemblers = new Map<string, Reassembler>();
  private chain: Promise<unknown> = Promise.resolve();
  private waiting: Waiting | null = null;
  private keepalive: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private reopening = false;
  private setUpRun = 0;
  private attempt = 0;
  private stopped = false;
  private startedAt = 0;
  private startRetried = false;
  private startRetryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly opts: Required<ClientOptions>;

  constructor(
    private readonly link: Link,
    readonly codec: Codec,
    options: ClientOptions = {},
  ) {
    this.opts = {
      keepaliveMs: options.keepaliveMs ?? 10_000,
      answerMs: options.answerMs ?? 4000,
      retries: options.retries ?? 3,
      now: options.now ?? (() => new Date()),
      readToday: options.readToday ?? true,
    };
    link.onNotify((char, bytes) => this.onNotify(char, bytes));
    link.onDown((reason) => this.onDown(reason));
  }

  get name(): string | undefined {
    return this.link.name;
  }

  current(): RealValues {
    return { ...this.values };
  }

  on(fn: (ev: ClientEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Subscribe, read, start the live heart rate. A failed read is a note, not an error. */
  async start(): Promise<void> {
    for (const framing of Object.values(this.codec.framings)) {
      if (!framing.notifyRef) continue;
      await this.link.subscribe(this.codec.notifyCharacteristic(framing).uuid);
    }
    // a drop while subscribing already scheduled a retry, which runs the set-up when it is back
    if (this.stopped || this.retryTimer || this.reopening) return;
    this.set({ link_up: true });
    await this.setUp();
  }

  /** Stop the measurement (best effort) and close the link. */
  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    this.clearTimers();
    // an answer still awaited (a slow steps history, say) must not hold the stop back
    this.finishWaiting();
    if (this.values.link_up && this.codec.commands.has(CMD.realtimeStop)) {
      await this.request(CMD.realtimeStop, { data_type: HEART_RATE }).catch(() => undefined);
    }
    this.finishWaiting();
    this.link.close();
    this.set({ link_up: false, heart_rate: 0 });
  }

  // --- start-up and the live measurement

  private async setUp(): Promise<void> {
    // a drop (or stop) while this runs makes it stale: a later setUp owns the keep-alive then
    const run = ++this.setUpRun;
    const stale = () => this.stopped || run !== this.setUpRun || !this.values.link_up;
    const steps: [string, FieldValues][] = [
      [CMD.setTime, clockValues(this.opts.now())],
      [CMD.battery, {}],
      [CMD.firmware, {}],
      [CMD.hardware, {}],
    ];
    for (const [name, values] of steps) {
      if (stale()) return;
      if (!this.codec.commands.has(name)) continue;
      try {
        const d = await this.request(name, values);
        // the texts hold the maker's model code: keep only the version number in them
        if (d && name === CMD.firmware) this.set({ firmware: textRead(String(d.fields.version ?? "")) });
        if (d && name === CMD.hardware) this.set({ hardware: textRead(String(d.fields.version ?? "")) });
      } catch (err) {
        this.emit({ type: "note", text: `${name}: ${err instanceof Error ? err.message : String(err)}` });
      }
    }
    if (stale() || !this.codec.commands.has(CMD.realtimeStart)) return;
    if (this.startRetryTimer) clearTimeout(this.startRetryTimer);
    this.startRetryTimer = null;
    this.startRetried = false;
    this.startedAt = Date.now();
    try {
      await this.request(CMD.realtimeStart, { data_type: HEART_RATE, action: "start" });
    } catch (err) {
      this.emit({ type: "note", text: `${CMD.realtimeStart}: ${err instanceof Error ? err.message : String(err)}` });
    }
    if (this.codec.commands.has(CMD.realtimeKeepalive) && !stale()) {
      if (this.keepalive) clearInterval(this.keepalive);
      this.keepalive = setInterval(() => {
        this.request(CMD.realtimeKeepalive).catch(() => undefined);
      }, this.opts.keepaliveMs);
    }
    // today's activity, once: the spec's day 0 of the steps history (the live reports keep it current
    // afterwards). After the live start and not waited for: a unit that is slow to answer must not
    // hold up the heart rate or the "connected" line.
    if (this.opts.readToday && this.codec.commands.has(CMD.stepsHistory) && !stale()) {
      this.today = null;
      this.request(CMD.stepsHistory, { day_offset: 0 }).catch((err: unknown) => {
        this.emit({ type: "note", text: `${CMD.stepsHistory}: ${err instanceof Error ? err.message : String(err)}` });
      });
    }
  }

  /** Send one command; resolve with its answer (undefined for commands with none or a stream). */
  request(name: string, values: FieldValues = {}): Promise<Decoded | undefined> {
    const run = this.chain.then(() => this.exec(name, values));
    this.chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async exec(name: string, values: FieldValues): Promise<Decoded | undefined> {
    const codec = this.codec;
    const cmd = codec.command(name);
    if (cmd.transport === "gatt-read") {
      const d = codec.decodeRead(name, await this.link.read(codec.characteristicOf(name).uuid));
      this.emit({ type: "packet", decoded: d });
      return d;
    }
    const packet = codec.encodeRequest(name, values);
    const char = codec.writeCharacteristic(codec.framingOf(name)).uuid;
    const response = cmd.response ?? {};
    if (response.none || response.stream || (!response.fields && !response.packets)) {
      await this.link.write(char, packet);
      return undefined;
    }
    const answer = new Promise<Decoded | undefined>((resolve) => {
      const timer = setTimeout(() => {
        if (this.waiting?.timer === timer) this.waiting = null;
        resolve(undefined);
      }, this.opts.answerMs);
      this.waiting = { command: name, resolve, timer };
    });
    try {
      await this.link.write(char, packet);
    } catch (err) {
      this.finishWaiting();
      throw err;
    }
    const d = await answer;
    if (!d) throw new Error(`no answer in ${this.opts.answerMs} ms`);
    return d;
  }

  private finishWaiting(d?: Decoded): void {
    const w = this.waiting;
    if (!w) return;
    clearTimeout(w.timer);
    this.waiting = null;
    w.resolve(d);
  }

  // --- notifications

  /** An answer with the spec's error flag to the start (or a keep-alive) in the first seconds of a
   *  measurement: one band answered the first start that way and streamed after a second one.
   *  Send the start once more after a short wait, never more than once per set-up. */
  private onErrorAnswer(command: string | undefined): void {
    if (this.stopped || this.startRetried || this.startRetryTimer) return;
    if (command !== CMD.realtimeStart && command !== CMD.realtimeKeepalive) return;
    if (Date.now() - this.startedAt > START_RETRY_WINDOW_MS) return;
    this.startRetried = true;
    this.startRetryTimer = setTimeout(() => {
      this.startRetryTimer = null;
      if (this.stopped || !this.values.link_up) return;
      this.startedAt = Date.now();
      this.request(CMD.realtimeStart, { data_type: HEART_RATE, action: "start" }).catch((err: unknown) => {
        this.emit({ type: "note", text: `${CMD.realtimeStart}: ${err instanceof Error ? err.message : String(err)}` });
      });
    }, START_RETRY_DELAY_MS);
  }

  private onNotify(char: string, bytes: Uint8Array): void {
    const framing = this.codec.framingForNotify(char);
    if (!framing) return;
    let messages: Uint8Array[] = [bytes];
    if (framing.kind === "length-prefixed") {
      let r = this.reassemblers.get(framing.name);
      if (!r) {
        r = this.codec.reassembler(framing.name);
        this.reassemblers.set(framing.name, r);
      }
      try {
        messages = r.feed(bytes);
      } catch {
        this.reassemblers.delete(framing.name);
        this.emit({ type: "note", text: "dropped a damaged big-data message" });
        return;
      }
    }
    for (const message of messages) {
      const flagged = this.codec.errorAnswer(message, { char });
      if (flagged) {
        this.emit({ type: "note", text: `error answer to ${flagged.command ?? `command id ${flagged.id}`}` });
        this.onErrorAnswer(flagged.command);
        continue;
      }
      let d: Decoded;
      try {
        d = this.codec.decode(message, { char });
      } catch (err) {
        this.emit({ type: "note", text: `ignored an undecodable packet: ${err instanceof Error ? err.message : String(err)}` });
        continue;
      }
      this.emit({ type: "packet", decoded: d });
      const folded = foldToday(this.today, d);
      this.today = folded.acc;
      this.values = applyPacket(this.values, d);
      if (folded.done) this.values = { ...this.values, ...folded.done };
      this.emit({ type: "values", values: this.current() });
      if (this.waiting?.command === d.command) this.finishWaiting(d);
    }
  }

  // --- the link going away and coming back

  private onDown(reason: string): void {
    // one retry at a time: a drop reported while a retry waits or runs is the same drop
    if (this.stopped || this.retryTimer || this.reopening) return;
    if (this.keepalive) clearInterval(this.keepalive);
    this.keepalive = null;
    if (this.startRetryTimer) clearTimeout(this.startRetryTimer);
    this.startRetryTimer = null;
    this.reassemblers.clear();
    this.finishWaiting();
    this.set({ link_up: false, heart_rate: 0 });
    const final = this.attempt >= this.opts.retries;
    this.emit({ type: "down", reason, final });
    if (final) return;
    this.attempt += 1;
    const delay = 1000 * 2 ** (this.attempt - 1);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (this.stopped) return;
      this.reopening = true;
      this.link.reopen().then(
        () => {
          this.reopening = false;
          if (this.stopped) return;
          this.attempt = 0;
          this.set({ link_up: true });
          void this.setUp();
        },
        (err) => {
          this.reopening = false;
          this.onDown(err instanceof Error ? err.message : String(err));
        },
      );
    }, delay);
  }

  private clearTimers(): void {
    if (this.keepalive) clearInterval(this.keepalive);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.startRetryTimer) clearTimeout(this.startRetryTimer);
    this.keepalive = null;
    this.retryTimer = null;
    this.startRetryTimer = null;
  }

  private set(patch: Partial<RealValues>): void {
    this.values = { ...this.values, ...patch };
    this.emit({ type: "values", values: this.current() });
  }

  private emit(ev: ClientEvent): void {
    for (const fn of this.listeners) fn(ev);
  }
}
