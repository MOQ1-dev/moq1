// The host that owns the twin: the Twin, the FaultyLink and an optional RecordingPlayer on a tick
// loop, with fan-out of packets to listeners and a stream of published events (state snapshot,
// packet-log record, fault, link up/down). Port of TwinHost in twin/transports/base.py, without
// the asyncio and WebSocket parts: the loop is a timer (`start` / `stop`) or the caller's own
// calls to `pump()`.

import { FixedFraming } from "@moq1/sdk";
import { ATT_OVERHEAD, FaultConfig, FaultyLink, type FaultParams } from "./faults";
import { Twin, type Outgoing, type TwinEvent } from "./engine";
import type { PacketRecordData } from "./packetlog";
import { KeyError, ValueError, floorDiv, formatG, pyRound, repr, str, strRepr, toFloat, truthy } from "./py";
import { RecordingPlayer, parseRecording, type Recording } from "./recordings";
import type { Slot } from "./state";
import { dayOf, minuteOfDay } from "./time";

export const SETTABLE = [
  "heart_rate",
  "hrv",
  "spo2",
  "battery",
  "steps",
  "calories",
  "distance",
  "charging",
  "worn",
] as const;
export const MAX_MTU = 517;
export const FAULTS = ["latency", "mtu", "packet_loss", "disconnect", "low_battery", "not_worn", "charging"] as const;
/** Simulated touches (a twin control, unverified). "double" is two single presses DOUBLE_GAP_S
 *  apart: the spec's button_event has no double value. */
export const TOUCHES = ["single", "double", "long_press"] as const;
export type Touch = (typeof TOUCHES)[number];
export const DOUBLE_GAP_S = 0.25;

/** A control request is invalid (unknown field, fault or recording; bad value). */
export class HostError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "HostError";
  }
}

export interface RecordingStatus {
  name: string | null;
  finished: boolean;
  position_s: number;
  duration_s: number;
}

/** The state the panel and tools show. Same keys as the Python twin's snapshot(). */
export interface Snapshot {
  type: "state";
  device: string;
  simulated: true;
  link_up: boolean;
  heart_rate: number;
  hrv: number;
  spo2: number;
  steps: number;
  calories: number;
  distance: number;
  battery: number;
  charging: boolean;
  worn: boolean;
  sleep_stage: string | null;
  live: string[];
  faults: string[];
  locked: string[];
  recording: RecordingStatus | null;
  recordings: string[];
  firmware: string;
  hardware: string;
}

/** Everything the host publishes: same shapes as publish() in the Python twin. */
export type HostEvent =
  | Snapshot
  | { type: "log"; record: PacketRecordData }
  | { type: "fault"; name: string; on: boolean; params: Record<string, unknown> }
  | { type: "event"; kind: string; detail: Record<string, unknown> };

export interface TwinHostOptions {
  /** Seed of the fault link's random numbers. Default 0. */
  seed?: number;
  /** Milliseconds between ticks of `start()`. Default 50. */
  tickIntervalMs?: number;
  /** Recordings by name (the file name without `.jsonl`): the JSONL text of each. */
  recordings?: Record<string, string>;
  /** Seconds on a clock that only goes forward. Default performance.now() / 1000. */
  monotonic?: () => number;
}

function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => jsonEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

export class TwinHost {
  readonly twin: Twin;
  readonly link: FaultyLink;
  player: RecordingPlayer | null = null;
  recordingName: string | null = null;
  readonly tickIntervalMs: number;
  readonly activeFaults = new Map<string, Record<string, unknown>>();
  private readonly clock: () => number;
  private readonly t0: number;
  private readonly recordingTexts: Record<string, string>;
  private notifyListeners: ((out: Outgoing) => void)[] = [];
  private linkListeners: ((up: boolean, reason: string) => void)[] = [];
  private subscribers: ((event: HostEvent) => void)[] = [];
  private logSeen: number;
  private lastState: Record<string, unknown> | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(twin: Twin, opts: TwinHostOptions = {}) {
    this.twin = twin;
    this.link = new FaultyLink(twin, new FaultConfig(), opts.seed ?? 0);
    this.tickIntervalMs = opts.tickIntervalMs ?? 50;
    this.recordingTexts = { ...(opts.recordings ?? {}) };
    this.clock = opts.monotonic ?? (() => performance.now() / 1000);
    this.t0 = this.clock();
    this.logSeen = twin.log.total;
    twin.onEvent = (ev) => this.onTwinEvent(ev);
    twin.monotonic = () => this.now(); // live-measurement timing follows the host clock
  }

  // --- spec helpers

  get deviceId(): string {
    return this.twin.spec.id ?? "unknown";
  }

  uartWriteUuid(): string {
    const codec = this.twin.codec;
    const ref = (codec.framings[codec.defaultFraming] as { writeRef?: string }).writeRef as string;
    return codec.characteristic(ref).uuid;
  }

  /** Names of the recordings the host can play, sorted. */
  recordings(): string[] {
    return Object.keys(this.recordingTexts).sort();
  }

  // --- time

  /** Seconds since the host was created, on the host's monotonic clock. */
  now(): number {
    return this.clock() - this.t0;
  }

  // --- subscriptions

  addNotifyListener(fn: (out: Outgoing) => void): void {
    this.notifyListeners.push(fn);
  }

  removeNotifyListener(fn: (out: Outgoing) => void): void {
    const i = this.notifyListeners.indexOf(fn);
    if (i >= 0) this.notifyListeners.splice(i, 1);
  }

  addLinkListener(fn: (up: boolean, reason: string) => void): void {
    this.linkListeners.push(fn);
  }

  removeLinkListener(fn: (up: boolean, reason: string) => void): void {
    const i = this.linkListeners.indexOf(fn);
    if (i >= 0) this.linkListeners.splice(i, 1);
  }

  /** Receive every published event. */
  subscribe(fn: (event: HostEvent) => void): void {
    this.subscribers.push(fn);
  }

  unsubscribe(fn: (event: HostEvent) => void): void {
    const i = this.subscribers.indexOf(fn);
    if (i >= 0) this.subscribers.splice(i, 1);
  }

  publish(event: HostEvent): void {
    for (const fn of [...this.subscribers]) {
      try {
        fn(event);
      } catch {
        // a broken subscriber must not stop the twin
      }
    }
  }

  private onTwinEvent(ev: TwinEvent): void {
    this.publish({ type: "event", kind: ev.kind, detail: ev.detail });
    if (ev.kind === "link_dropped" || ev.kind === "link_up") {
      const up = ev.kind === "link_up";
      const reason = str(ev.detail.reason ?? "");
      for (const fn of [...this.linkListeners]) fn(up, reason);
    }
  }

  // --- snapshots

  snapshot(): Snapshot {
    const s = this.twin.state;
    let rec: RecordingStatus | null = null;
    if (this.player !== null) {
      rec = {
        name: this.recordingName,
        finished: this.player.finished,
        position_s: pyRound(this.position(), 1),
        duration_s: this.player.recording.duration,
      };
    }
    return {
      type: "state",
      device: this.deviceId,
      simulated: true,
      link_up: this.twin.linkUp,
      heart_rate: s.heart_rate,
      hrv: s.hrv,
      spo2: s.spo2,
      steps: s.steps,
      calories: s.calories,
      distance: s.distance,
      battery: s.battery,
      charging: s.charging,
      worn: s.worn,
      sleep_stage: s.sleep_stage,
      live: [...s.live.keys()].sort(),
      faults: [...this.activeFaults.keys()].sort(),
      locked: [...s.locked].sort(),
      recording: rec,
      recordings: this.recordings(),
      firmware: s.firmware,
      hardware: s.hardware,
    };
  }

  private position(): number {
    const p = this.player;
    if (p === null || p.startedAt === null) return 0.0;
    return Math.min(p.recording.duration, (this.now() - p.startedAt) * p.speed);
  }

  // --- the pump

  /** One step: advance the recording, the link and the engine; fan out and publish. */
  pump(): Outgoing[] {
    const now = this.now();
    if (this.player !== null) this.player.update(now); // a finished player is kept so the panel can show it
    const outs = this.link.poll(now);
    for (const out of outs) for (const fn of [...this.notifyListeners]) fn(out);
    for (const rec of this.twin.log.since(this.logSeen)) {
      this.publish({ type: "log", record: rec.toDict() });
    }
    this.logSeen = this.twin.log.total;
    const snap = this.snapshot();
    const { recording: recPos, ...snapCmp } = snap;
    if (this.lastState === null || !jsonEqual(snapCmp, this.lastState) || (recPos !== null && !recPos.finished)) {
      this.lastState = snapCmp;
      this.publish(snap);
    }
    return outs;
  }

  /** One tick of the loop: pump, and if that fails, leave a trace in the packet log and carry on. */
  private tick(): void {
    try {
      this.pump();
    } catch (e) {
      const rec = this.twin.record("fault", "", new Uint8Array(0));
      rec.command = "host_error";
      rec.summary = `host error ${e instanceof Error ? e.name : "Error"}: ${e instanceof Error ? e.message : String(e)}`;
      rec.note = "the host loop caught an exception and carries on";
    }
  }

  /** Run the tick loop on a timer until `stop()`. */
  start(intervalMs: number = this.tickIntervalMs): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.tick(), intervalMs);
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  // --- GATT-like operations (used by transports)

  write(charUuid: string, data: ArrayLike<number>): void {
    this.link.send(charUuid, data, this.now());
    this.pump();
  }

  read(charUuid: string): Uint8Array {
    if (!this.twin.linkUp) throw new HostError("link is down");
    return this.twin.read(charUuid);
  }

  // --- control operations (panel, MCP)

  setField(name: string, value: unknown): void {
    const s = this.twin.state;
    if (!(SETTABLE as readonly string[]).includes(name)) {
      throw new HostError(`cannot set ${strRepr(name)}; settable: ${SETTABLE.join(", ")}`);
    }
    if (s.locked.has(name)) throw new HostError(`${name} is held by an active fault; clear the fault first`);
    if (name === "charging" || name === "worn") {
      s[name] = truthy(value);
    } else if (name === "steps" || name === "calories" || name === "distance") {
      this.setTotal(name, toInt(name, value, 0, 10_000_000));
    } else {
      let hi = name !== "battery" ? 255 : 100;
      if (name === "spo2") hi = 100;
      s[name as "heart_rate" | "hrv" | "spo2" | "battery"] = toInt(name, value, 0, hi);
    }
    this.pump();
  }

  /** Make today's total `total` by adjusting the step slots (current slot first). */
  private setTotal(attr: "steps" | "calories" | "distance", total: number): void {
    const s = this.twin.state;
    const now = s.clock.now();
    const slots = s.daySlots(dayOf(now));
    let diff = total - s[attr];
    const current = floorDiv(minuteOfDay(now), 15);
    const order: number[] = [];
    for (let i = current; i >= 0; i--) order.push(i);
    for (let i = 95; i > current; i--) order.push(i);
    for (const i of order) {
      if (diff === 0) break;
      const slot = slots[i] as Slot;
      const cur = slot[attr];
      const next = Math.max(0, Math.min(65535, cur + diff));
      slot[attr] = next;
      diff -= next - cur;
    }
  }

  /** Smallest MTU that still carries one fixed packet: packet length + 3 (ATT overhead). */
  private minMtu(): number {
    const codec = this.twin.codec;
    const fr = codec.framings[codec.defaultFraming];
    return (fr instanceof FixedFraming ? fr.length : 16) + ATT_OVERHEAD;
  }

  /** Validate user-supplied fault parameters; throws HostError. */
  private cleanFaultParams(name: string, params: Record<string, unknown>): FaultParams {
    const allowedByFault: Record<string, string[]> = {
      latency: ["latency_ms", "jitter_ms"],
      mtu: ["mtu"],
      packet_loss: ["p", "loss_in", "loss_out"],
      disconnect: ["rate_per_min"],
    };
    const allowed = allowedByFault[name] ?? [];
    const extra = Object.keys(params).filter((k) => !allowed.includes(k));
    if (extra.length > 0) {
      throw new HostError(
        `fault ${name} does not take ${repr(extra.sort())}; allowed: ${repr([...allowed].sort())}`,
      );
    }
    const out: FaultParams = {};
    for (const [key, value] of Object.entries(params)) {
      if (key === "mtu") out[key] = toInt("mtu", value, this.minMtu(), MAX_MTU);
      else if (key === "p" || key === "loss_in" || key === "loss_out") out[key] = toNumber(key, value, 0.0, 1.0);
      else if (key === "latency_ms" || key === "jitter_ms") out[key] = toNumber(key, value, 0.0, 60_000.0);
      else out[key] = toNumber(key, value, 0.0, 6_000.0); // rate_per_min
    }
    return out;
  }

  fault(name: string, on: boolean, rawParams?: Record<string, unknown> | null): void {
    if (!(FAULTS as readonly string[]).includes(name)) {
      throw new HostError(`unknown fault ${strRepr(name)}; known: ${FAULTS.join(", ")}`);
    }
    if (rawParams !== undefined && rawParams !== null && (typeof rawParams !== "object" || Array.isArray(rawParams))) {
      throw new HostError("fault params must be an object");
    }
    let params: FaultParams = on ? this.cleanFaultParams(name, { ...(rawParams ?? {}) }) : {};
    try {
      if (on) {
        const empty = Object.keys(params).length === 0;
        if (name === "packet_loss" && empty) params = { p: 0.3 };
        if (name === "latency" && empty) params = { latency_ms: 300.0, jitter_ms: 50.0 };
        if (name === "mtu" && !("mtu" in params)) throw new HostError("fault mtu needs a 'mtu' parameter");
        const inject: FaultParams = { ...params };
        if (name === "disconnect" && !("rate_per_min" in params)) inject.now = this.now();
        this.link.inject(name, inject);
        if (name !== "disconnect" || "rate_per_min" in params) this.activeFaults.set(name, { ...params });
      } else {
        this.link.clear(name);
        this.activeFaults.delete(name);
      }
    } catch (e) {
      if (e instanceof HostError || e instanceof ValueError || e instanceof KeyError || (e instanceof Error && e.name === "TypeError")) {
        throw new HostError(e.message);
      }
      throw e;
    }
    this.publish({ type: "fault", name, on, params: { ...params } });
    this.pump();
  }

  /**
   * Simulate a touch on the device: the spec's `device_report` (`button_event`) goes to the app on
   * the next ticks, and an event `touch` is published for views. Simulated, not checked on a real
   * device. Throws HostError for an unknown touch, a spec without button events, or a link down.
   */
  touch(gesture: unknown): void {
    const g = str(gesture);
    if (!(TOUCHES as readonly string[]).includes(g)) {
      throw new HostError(`unknown touch ${strRepr(g)}; known: ${TOUCHES.join(", ")}`);
    }
    if (!this.twin.canPress()) throw new HostError(`${this.deviceId} has no button_event report in its spec`);
    if (!this.twin.linkUp) throw new HostError("link is down");
    const now = this.now();
    if (g === "double") {
      this.twin.press("single", now);
      this.twin.press("single", now + DOUBLE_GAP_S);
    } else {
      this.twin.press(g, now);
    }
    this.publish({ type: "event", kind: "touch", detail: { gesture: g } });
    this.pump();
  }

  play(name: string | null, speed: unknown = 1.0, loop = false): void {
    if (name === null) {
      this.player = null;
      this.recordingName = null;
      this.twin.state.sleep_stage = null;
      this.pump();
      this.publish(this.snapshot());
      return;
    }
    if (!this.recordings().includes(name)) {
      throw new HostError(`unknown recording ${repr(name)}; known: ${this.recordings().join(", ")}`);
    }
    const rec: Recording = parseRecording(this.recordingTexts[name] as string, `${name}.jsonl`);
    this.player = new RecordingPlayer(this.twin.state, rec, toFloat(speed), loop);
    this.recordingName = name;
    this.player.start(this.now());
    this.pump();
    this.publish(this.snapshot());
  }

  /** Apply one /control message; throws HostError when it is invalid. */
  handleControl(msg: Record<string, unknown>): void {
    const kind = msg.type;
    if (kind === "set") {
      this.setField(str(msg.field), msg.value);
    } else if (kind === "fault") {
      const rest = Object.fromEntries(
        Object.entries(msg).filter(([k]) => !["type", "name", "on", "params"].includes(k)),
      );
      const params = truthy(msg.params) ? (msg.params as Record<string, unknown>) : rest;
      this.fault(str(msg.name), "on" in msg ? truthy(msg.on) : true, params);
    } else if (kind === "recording") {
      this.play((msg.name ?? null) as string | null, "speed" in msg ? msg.speed : 1.0, "loop" in msg ? truthy(msg.loop) : false);
    } else if (kind === "touch") {
      this.touch(msg.gesture);
    } else {
      throw new HostError(`unknown control message type ${repr(kind)}`);
    }
  }
}

function toNumber(name: string, value: unknown, lo: number, hi: number): number {
  if (typeof value !== "number") throw new HostError(`${name} needs a number, got ${repr(value)}`);
  if (!Number.isFinite(value) || !(lo <= value && value <= hi)) {
    throw new HostError(`${name} must be a number between ${formatG(lo)} and ${formatG(hi)}`);
  }
  return value;
}

function toInt(name: string, value: unknown, lo: number, hi: number): number {
  if (typeof value !== "number") throw new HostError(`${name} needs a number, got ${repr(value)}`);
  if (!Number.isFinite(value)) throw new HostError(`${name} must be a finite number`);
  const v = Math.trunc(value);
  if (!(lo <= v && v <= hi)) throw new HostError(`${name} must be between ${lo} and ${hi}`);
  return v;
}
