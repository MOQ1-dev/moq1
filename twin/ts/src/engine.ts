// The twin engine: dispatch writes, build answers, run streams. Port of twin/core/engine.py.
//
// Handlers are registered by command NAME and return field VALUES, never bytes:
// - null: no answer;
// - an object: one answer packet (field name -> value);
// - an array of [packet kind, values]: a multi-packet answer.
// The codec turns values into bytes using the spec's layouts, consts and match values.

import {
  Codec,
  CodecError,
  FramingError,
  LengthPrefixedFraming,
  UnknownCommand,
  type Decoded,
  type FieldSpec,
  type FieldValues,
  type Framing,
  type Reassembler,
  type Spec,
} from "@moq1/sdk";
import { arrayCount, edgeCaseValues, framingForWriteUuid, notifyUuid, summarize } from "./codec-ext";
import { PacketLog, PacketRecord } from "./packetlog";
import { KeyError, floorDiv, hexText, repr, strRepr } from "./py";
import {
  DeviceState,
  HRV_SLOT_MINUTES,
  HR_SLOT_MINUTES,
  LiveMeasurement,
  STRESS_SLOT_MINUTES,
  TEMP_SLOT_MINUTES,
  tempToRaw,
} from "./state";
import { MAX_DAY, MIN_DAY, civilFromDays, datetimeError, isoMs, naiveMs } from "./time";

// Live data types whose answer layout no source documents: the twin answers them with a temporary
// error and value 0 (the spec's realtime_start edge case below).
const NO_LIVE_VALUE = new Set(["blood_pressure", "blood_sugar", "ecg", "fatigue", "health_check"]);
const BEYOND_THREE = "data_types_beyond_heart_rate_spo2_and_hrv";

export type HandlerResult = null | FieldValues | [string, FieldValues][];
export type Handler = (twin: Twin, req: FieldValues) => HandlerResult;

/** Command handlers by spec command name. */
export const HANDLERS: Record<string, Handler> = {};
/** GATT read handlers by characteristic name. */
export const READERS: Record<string, (state: DeviceState) => Uint8Array> = {};

/** Raised by a handler: ignore this packet and log the reason. */
export class Reject extends Error {
  constructor(message: string) {
    super(message);
    this.name = "Reject";
  }
}

/** A notification or read answer the twin sends toward the app. */
export interface Outgoing {
  charUuid: string;
  data: Uint8Array;
}

/** Something that happened on the device that has no packet (blink, link drop). */
export interface TwinEvent {
  kind: string;
  detail: Record<string, unknown>;
}

export interface TwinOptions {
  state?: DeviceState;
  clock?: DeviceState["clock"];
  /** Seconds on a clock that only goes forward; default performance.now() / 1000. */
  monotonic?: () => number;
}

function typeName(e: unknown): string {
  return e instanceof Error ? e.name : "Error";
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

/** A simulated device speaking the protocol described by one spec. */
export class Twin {
  streamInterval = 1.0; // seconds between live-measurement answers
  liveActivityInterval = 2.0; // seconds between live_activity reports while totals change

  readonly spec: Spec;
  readonly codec: Codec;
  /** Other action bytes that also start a live measurement, from the spec's realtime_start edge
   *  cases "action byte is <n>" that carry a `value`: value -> [edge-case key, confidence]. */
  readonly startActionAliases: Map<number, [string, string]>;
  state: DeviceState;
  readonly log = new PacketLog();
  readonly events: TwinEvent[] = [];
  linkUp = true;
  onEvent: ((ev: TwinEvent) => void) | null = null;
  monotonic: () => number;
  private current: PacketRecord | null = null;
  private readonly rx = new Map<string, Reassembler>(); // per-framing reassembly of incoming writes
  private reportedBattery: [number, boolean];
  private reportedLive: [number, number, number];
  private liveLast: number | null = null;
  /** Button reports waiting for their time (see press): [due on the monotonic clock, event]. */
  private pendingPresses: [number, string][] = [];

  constructor(spec: Spec, opts: TwinOptions = {}) {
    this.spec = spec;
    this.codec = new Codec(spec);
    this.startActionAliases = edgeCaseValues(this.codec, "realtime_start", "action byte is ");
    this.state = opts.state ?? DeviceState.seeded();
    if (opts.clock !== undefined) this.state.clock = opts.clock;
    this.state.applyProfile(spec.id ?? ""); // no-op for the band
    this.monotonic = opts.monotonic ?? (() => performance.now() / 1000);
    this.reportedBattery = [this.state.battery, this.state.charging];
    this.reportedLive = this.liveTotals();
  }

  static fromSpec(spec: Spec, opts: TwinOptions = {}): Twin {
    return new Twin(spec, opts);
  }

  // --- events and link

  emitEvent(kind: string, detail: Record<string, unknown> = {}): void {
    const ev: TwinEvent = { kind, detail };
    this.events.push(ev);
    this.onEvent?.(ev);
  }

  dropLink(reason = ""): void {
    this.linkUp = false;
    this.rx.clear();
    this.pendingPresses = [];
    this.state.live.clear();
    this.emitEvent("link_dropped", { reason });
  }

  reconnect(): void {
    this.linkUp = true;
    this.rx.clear();
    this.emitEvent("link_up");
  }

  /** After a factory reset the live totals start again from the cleared state. */
  resetReportedLive(): void {
    this.reportedLive = this.liveTotals();
  }

  // --- simulated touches (a twin control, not a protocol fact: see press)

  /** Whether this spec has a device_report kind the twin can send for a press. */
  canPress(): boolean {
    return this.reportKinds().has("button_event");
  }

  /**
   * Simulate a press on the device: a `device_report` of kind `button_event` with `event` (a value
   * of that field's enum, e.g. "single" or "long_press") goes out on the next tick at or after
   * `at` (monotonic seconds; default now). Nothing is queued while the link is down, as a real
   * device has nobody to tell. The report is vendor-doc in the spec and not checked on a real
   * device: when a real device sends it, and in which bytes for a ring, is a spec gap.
   */
  press(event: string, at?: number): boolean {
    if (!this.linkUp || !this.canPress()) return false;
    this.pendingPresses.push([at ?? this.monotonic(), event]);
    return true;
  }

  /** Handlers call this when they use a spec edge case marked `confidence: unknown`. */
  relyOnUnknown(name: string): void {
    this.current?.addUnknown(name);
  }

  // --- logging

  /** Add a record to the packet log, stamped with the device clock. */
  record(direction: string, charUuid: string, data: Uint8Array): PacketRecord {
    const rec = new PacketRecord(isoMs(this.state.clock.now()), direction, charUuid, hexText(data));
    return this.log.add(rec);
  }

  private ignore(rec: PacketRecord, why: string): Outgoing[] {
    rec.note = `ignored: ${why}`;
    return [];
  }

  // --- writes

  handleWrite(charUuid: string, input: ArrayLike<number>): Outgoing[] {
    const data = Uint8Array.from(input);
    const rec = this.record("in", charUuid, data);
    if (!this.linkUp) return this.ignore(rec, "link is down");
    const framing = framingForWriteUuid(this.codec, charUuid);
    if (framing === undefined) return this.ignore(rec, "not a write characteristic of this spec");
    if (framing instanceof LengthPrefixedFraming) {
      let asm = this.rx.get(framing.name);
      if (asm === undefined) {
        asm = framing.reassembler();
        this.rx.set(framing.name, asm);
      }
      const messages = asm.feed(data);
      if (messages.length === 0) {
        if (asm.pending === 0) return this.ignore(rec, "no magic byte in this chunk");
        rec.note = `buffered: ${asm.pending} byte(s) of a longer message`;
        return [];
      }
      const out: Outgoing[] = [];
      messages.forEach((msg, i) => {
        const r = i === 0 ? rec : this.record("in", charUuid, msg);
        if (i === 0 && !sameBytes(msg, data)) r.note = `message of ${msg.length} bytes completed`;
        out.push(...this.dispatch(r, framing, msg));
      });
      return out;
    }
    return this.dispatch(rec, framing, data);
  }

  private dispatch(rec: PacketRecord, framing: Framing, data: Uint8Array): Outgoing[] {
    let decoded: Decoded;
    try {
      decoded = this.codec.decode(data, { direction: "request", framing: framing.name });
    } catch (e) {
      if (e instanceof FramingError || e instanceof UnknownCommand) return this.ignore(rec, e.message);
      if (e instanceof CodecError) return this.ignore(rec, `cannot decode: ${e.message}`);
      throw e;
    }
    rec.command = decoded.command;
    rec.kind = decoded.kind;
    rec.summary = summarize(this.codec, decoded);
    for (const u of decoded.unknownFields) rec.addUnknown(u);
    const spec = this.codec.command(decoded.command);
    if ((spec.response ?? {}).none) {
      for (const u of this.codec.unknownFields(spec, "response")) rec.addUnknown(u); // relying on "no answer" when that is itself unknown
    }
    if (decoded.warnings.length > 0) {
      rec.note = decoded.warnings.join("; ");
      for (const w of decoded.warnings) {
        // a const mismatch is a spec edge case (e.g. keepalive 0x33)
        rec.addUnknown(`${decoded.command}.edge_case.${(w.split("=")[0] as string)}_differs_from_const`);
      }
    }
    const fn = Object.hasOwn(HANDLERS, decoded.command) ? HANDLERS[decoded.command] : undefined;
    if (fn === undefined) return this.ignore(rec, `no handler for ${decoded.command}`);
    this.current = rec;
    let result: HandlerResult;
    try {
      result = fn(this, decoded.fields);
    } catch (e) {
      if (e instanceof Reject) return this.ignore(rec, e.message);
      // a handler bug must never escape into a transport
      rec.note = `internal error: handler failed: ${typeName(e)}: ${(e as Error).message}`;
      return [];
    } finally {
      this.current = null;
    }
    try {
      return this.answers(decoded.command, result);
    } catch (e) {
      if (e instanceof CodecError) {
        rec.note = `internal error: cannot encode answer: ${e.message}`;
        return [];
      }
      throw e;
    }
  }

  private answers(command: string, result: HandlerResult): Outgoing[] {
    if (result === null) return [];
    const resp = this.codec.command(command).response ?? {};
    if (resp.none) throw new CodecError(`${command} has no answer but its handler returned one`);
    const pairs: [string | null, FieldValues][] = Array.isArray(result) ? result : [[null, result]];
    const out: Outgoing[] = [];
    for (const [kind, values] of pairs) {
      if (Boolean(resp.packets && resp.packets.length > 0) !== (kind !== null)) {
        throw new CodecError(`${command}: handler result does not match the response shape`);
      }
      out.push(this.send(command, values, kind ?? undefined));
    }
    return out;
  }

  /** Encode an answer or report, log it and return it for delivery. */
  send(command: string, values: FieldValues, kind?: string): Outgoing {
    const data = this.codec.encodeResponse(command, values, kind);
    const framing = this.codec.framingOf(command);
    const char = notifyUuid(this.codec, framing);
    const decoded = this.codec.decode(data, { direction: "response", framing: framing.name });
    const rec = this.record("out", char, data);
    rec.command = command;
    rec.kind = decoded.kind;
    rec.summary = summarize(this.codec, decoded);
    rec.unknown_fields = [...decoded.unknownFields];
    if (command === "device_report" && kind === "battery") {
      // keeps tick() from repeating it
      this.reportedBattery = [this.state.battery, this.state.charging];
    }
    return { charUuid: char, data };
  }

  // --- streams

  /** Advance streams: one answer per running live measurement per `streamInterval`. */
  tick(at?: number): Outgoing[] {
    if (!this.linkUp) return [];
    const now = at ?? this.monotonic();
    const out: Outgoing[] = [];
    for (const m of [...this.state.live.values()]) {
      if (m.paused) continue;
      if (m.last_emit === null || now - m.last_emit >= this.streamInterval - 1e-9) {
        m.last_emit = now;
        out.push(this.send("realtime_start", this.liveAnswer(m.kind)));
      }
    }
    out.push(...this.deviceReports(now));
    return out;
  }

  // --- device reports (notifications the device sends on its own)

  private reportKinds(): Set<string> {
    const notif = this.codec.notifications.get("device_report");
    if (notif === undefined) return new Set();
    return new Set((notif.response?.packets ?? []).map((p) => p.kind));
  }

  private liveTotals(): [number, number, number] {
    const s = this.state;
    return [s.steps, s.calories, s.distance];
  }

  private deviceReports(now: number): Outgoing[] {
    const kinds = this.reportKinds();
    const out: Outgoing[] = [];
    const battery: [number, boolean] = [this.state.battery, this.state.charging];
    if (battery[0] !== this.reportedBattery[0] || battery[1] !== this.reportedBattery[1]) {
      this.reportedBattery = battery;
      if (kinds.has("battery")) {
        out.push(this.send("device_report", { level: battery[0], charging: battery[1] }, "battery"));
      }
    }
    if (this.pendingPresses.length > 0) {
      const ready = this.pendingPresses.filter(([at]) => at <= now + 1e-9);
      this.pendingPresses = this.pendingPresses.filter(([at]) => at > now + 1e-9);
      for (const [, event] of ready) out.push(this.send("device_report", { event }, "button_event"));
    }
    const totals = this.liveTotals();
    const due = this.liveLast === null || now - this.liveLast >= this.liveActivityInterval;
    const changed = totals.some((v, i) => v !== this.reportedLive[i]);
    if (changed && due) {
      this.reportedLive = totals;
      this.liveLast = now;
      if (kinds.has("live_activity")) {
        const [steps, calories, distance] = totals;
        out.push(this.send("device_report", { steps, calories, distance }, "live_activity"));
      }
    }
    return out;
  }

  /** The realtime_start answer values for the current state (not worn: error, value 0). */
  liveAnswer(kind: string): FieldValues {
    if (!this.state.worn) return { data_type: kind, error_code: "not_worn", value: 0 };
    if (NO_LIVE_VALUE.has(kind)) {
      // the value layout is not documented: a temporary error
      this.relyOnUnknown(`realtime_start.edge_case.${BEYOND_THREE}`);
      return { data_type: kind, error_code: "temporary_error", value: 0 };
    }
    const value: Record<string, number> = {
      heart_rate: this.state.heart_rate,
      spo2: this.state.spo2,
      hrv: this.state.hrv,
      stress: this.state.stress, // 0 to 100, illustrative (spec edge case)
      skin_temperature: this.state.skinTempRaw, // scale unknown in the spec
    };
    if (kind === "skin_temperature") this.relyOnUnknown("realtime_start.edge_case.skin_temperature_scale");
    if (kind === "stress") this.relyOnUnknown(`realtime_start.edge_case.${BEYOND_THREE}`);
    if (!(kind in value)) throw new KeyError(kind);
    return { data_type: kind, error_code: "ok", value: value[kind] };
  }

  // --- GATT reads

  read(charUuid: string): Uint8Array {
    const ch = this.codec.charByUuid(charUuid);
    if (ch === undefined || ch.role !== "read") {
      throw new KeyError(`${charUuid} is not a read characteristic of this spec`);
    }
    const fn = Object.hasOwn(READERS, ch.name) ? READERS[ch.name] : undefined;
    if (fn === undefined) throw new KeyError(`no read handler for characteristic ${strRepr(ch.name)}`);
    const data = fn(this.state);
    const rec = this.record("read", ch.uuid, data);
    rec.command = ch.ref;
    rec.summary = `${ch.ref} = ${strRepr(new TextDecoder("utf-8").decode(data))}`;
    return data;
  }
}

// ----------------------------------------------------------------------------- readers

READERS.firmware_revision = (state) => new TextEncoder().encode(state.firmware);
READERS.hardware_revision = (state) => new TextEncoder().encode(state.hardware);

// ----------------------------------------------------------------------------- handlers

HANDLERS.set_time = (twin, req) => {
  const year = 2000 + (req.year as number);
  const [month, day, hour, minute, second] = [req.month, req.day, req.hour, req.minute, req.second] as number[];
  const problem = datetimeError(year, month as number, day as number, hour as number, minute as number, second as number);
  if (problem !== null) throw new Reject(`invalid date or time: ${problem}`);
  twin.relyOnUnknown("set_time.edge_case.time_zone");
  // stored as received; the time zone is an open question in the spec
  twin.state.clock.set(naiveMs(year, month as number, day as number, hour as number, minute as number, second as number));
  const respFields = (twin.codec.command("set_time").response?.fields ?? []) as readonly FieldSpec[];
  const values: FieldValues = {};
  for (const f of respFields) {
    if (f.type === "bool") {
      values[f.name] = twin.state.features[f.name] ?? false;
    } else if (f.type === "flags") {
      values[f.name] = Object.values(f.bits ?? {}).filter((n) => twin.state.features[n] ?? false);
    }
  }
  return values;
};

HANDLERS.battery = (twin) => ({ level: twin.state.battery, charging: twin.state.charging });

HANDLERS.blink = (twin) => {
  twin.emitEvent("blink");
  return null;
};

HANDLERS.reboot = (twin) => {
  twin.dropLink("reboot");
  return null;
};

HANDLERS.factory_reset = (twin) => {
  twin.state.factoryReset();
  twin.state.applyProfile(twin.spec.id ?? ""); // the ring's own defaults come back
  twin.resetReportedLive();
  twin.dropLink("factory_reset");
  return null;
};

HANDLERS.realtime_start = (twin, req) => {
  const kind = req.data_type;
  const action = req.action;
  if (typeof kind !== "string") throw new Reject(`unsupported data_type ${repr(kind)}`);
  const live = twin.state.live;
  const alias = typeof action === "number" ? twin.startActionAliases.get(action) : undefined;
  if (action === "start" || alias !== undefined) {
    if (alias !== undefined && alias[1] === "unknown") twin.relyOnUnknown(`realtime_start.edge_case.${alias[0]}`);
    live.set(kind, new LiveMeasurement(kind, twin.monotonic()));
    return twin.liveAnswer(kind);
  }
  const running = live.get(kind);
  if (action === "pause" && running !== undefined) running.paused = true;
  else if (action === "continue" && running !== undefined) running.paused = false;
  else if (action === "stop") live.delete(kind);
  else if (typeof action !== "string") throw new Reject(`unsupported action ${repr(action)}`);
  return null;
};

HANDLERS.realtime_stop = (twin, req) => {
  if (typeof req.data_type === "string") twin.state.live.delete(req.data_type);
  return null;
};

// The spec documents no timeout and no answer; accepted (any mode byte) and ignored.
HANDLERS.realtime_keepalive = () => null;

HANDLERS.heart_rate_settings = (twin, req) => {
  const auto = twin.state.hr_auto;
  const action = req.action;
  if (action !== "read" && action !== "write") throw new Reject(`unsupported action ${repr(action)}`);
  if (action === "write") {
    if (req.enabled !== "on" && req.enabled !== "off") {
      throw new Reject(`unsupported enabled value ${repr(req.enabled)}`);
    }
    auto.enabled = req.enabled === "on";
    auto.interval = req.interval as number;
  }
  const code = twin.codec.enumCode("heart_rate_settings", "request", "action", action);
  return { action: code, enabled: auto.enabled ? "on" : "off", interval: auto.interval };
};

/** Register the handler of an on/off settings command (spo2, stress, hrv): the switch lives in
 *  `DeviceState.<attr>`. Any enabled value other than "on" counts as off (spec edge case). */
function autoSwitch(command: string, attr: "spo2_auto" | "stress_auto" | "hrv_auto"): void {
  HANDLERS[command] = (twin, req) => {
    const action = req.action;
    if (action !== "read" && action !== "write") throw new Reject(`unsupported action ${repr(action)}`);
    if (action === "write") {
      const enabled = req.enabled;
      if (enabled !== "off" && enabled !== "on") twin.relyOnUnknown(`${command}.edge_case.off_written_as_2`);
      twin.state[attr] = enabled === "on";
    }
    const code = twin.codec.enumCode(command, "request", "action", action);
    return { action: code, enabled: twin.state[attr] ? "on" : "off" };
  };
}

autoSwitch("spo2_settings", "spo2_auto");
autoSwitch("stress_settings", "stress_auto");
autoSwitch("hrv_settings", "hrv_auto");

function actionOf(twin: Twin, command: string, req: FieldValues): [string, number] {
  const action = req.action;
  if (action !== "read" && action !== "write") throw new Reject(`unsupported action ${repr(action)}`);
  return [action, twin.codec.enumCode(command, "request", "action", action)];
}

HANDLERS.goals = (twin, req) => {
  const [action, code] = actionOf(twin, "goals", req);
  const goals = twin.state.goals;
  const names = ["steps", "calories", "distance", "exercise_minutes", "sleep_minutes"] as const;
  if (action === "write") for (const name of names) goals[name] = req[name] as number;
  twin.relyOnUnknown("goals.edge_case.byte_order_of_the_goals");
  return { action: code, steps: goals.steps, calories: goals.calories, distance: goals.distance, exercise_minutes: goals.exercise_minutes, sleep_minutes: goals.sleep_minutes };
};

HANDLERS.user_profile = (twin, req) => {
  const [action, code] = actionOf(twin, "user_profile", req);
  const profile = twin.state.profile as unknown as Record<string, unknown>;
  if (action === "write") {
    for (const name of ["time_format", "units", "sex"]) {
      if (typeof req[name] !== "string") throw new Reject(`unsupported ${name} value ${repr(req[name])}`);
    }
    for (const name of Object.keys(profile)) profile[name] = req[name];
  }
  twin.relyOnUnknown("user_profile.edge_case.answer_layout");
  return { action: code, ...profile } as FieldValues;
};

HANDLERS.today_summary = (twin) => {
  const s = twin.state;
  twin.relyOnUnknown("today_summary.edge_case.request_form");
  const activeSeconds = s.activeSlots(s.today()).length * 15 * 60;
  return {
    total_steps: s.steps,
    running_steps: 0, // the twin does not model running
    calories: s.calories,
    distance: s.distance,
    activity_seconds: Math.min(activeSeconds, 65535), // 15 minutes per active slot
  };
};

HANDLERS.menstruation_settings = (twin, req) => {
  const [action, code] = actionOf(twin, "menstruation_settings", req);
  const data = twin.state.menstruation as unknown as Record<string, unknown>;
  if (action === "write") for (const name of Object.keys(data)) data[name] = req[name];
  return { action: code, ...data } as FieldValues;
};

const TYPE_MAX: Record<string, number> = { u8: 255, u16: 65535, u24: 2 ** 24 - 1, u32: 2 ** 32 - 1 };

/** Largest value a field can carry: its spec range if present, else the type's maximum. */
function fieldMax(f: FieldSpec): number {
  if (f.range !== undefined) return Math.trunc(f.range[1] as number);
  return TYPE_MAX[f.type] ?? 255;
}

/** `today - n` days, or null when that is not a representable date. */
function daysBack(today: number, n: number): number | null {
  const day = today - n;
  return Number.isFinite(day) && day >= MIN_DAY && day <= MAX_DAY ? day : null;
}

/** The most days ago a record's `days_ago` field can report (from the spec). */
function daysAgoLimit(twin: Twin, command: string, group: string): number {
  const groupField = twin.codec.fieldSpec(command, "response", group);
  const sub = (groupField.fields ?? []).find((f) => f.name === "days_ago");
  if (sub === undefined) throw new StopIteration();
  return fieldMax(sub);
}

/** Python's StopIteration, which next() raises when nothing matches. */
class StopIteration extends Error {
  constructor() {
    super("");
    this.name = "StopIteration";
  }
}

/** days_ago for `day` when it lies within 0..limit days before `today`, else null. */
function reportable(today: number, day: number, limit: number): number | null {
  const ago = today - day;
  return ago >= 0 && ago <= limit ? ago : null;
}

// The vendor app sends the current local-shifted time (now plus the UTC offset), not midnight;
// other clients send midnight. Floor division gives the same calendar day for both.
function dayFromStart(dayStart: number): number {
  return floorDiv(dayStart, 86400);
}

HANDLERS.steps_history = (twin, req) => {
  const day = daysBack(twin.state.today(), req.day_offset as number);
  const date = day === null ? null : civilFromDays(day);
  // the answer carries a two-digit BCD year
  if (day === null || date === null || !(date.year >= 2000 && date.year <= 2099)) return [["no_data", {}]];
  const active = twin.state.activeSlots(day);
  if (active.length === 0) return [["no_data", {}]];
  const n = active.length;
  const out: [string, FieldValues][] = [
    ["header", { packet_count: n, calorie_scale_flag: twin.state.calorie_scale_flag }],
  ];
  active.forEach(([slotNo, s], idx) => {
    out.push([
      "slot",
      {
        year: date.year - 2000,
        month: date.month,
        day: date.day,
        slot: slotNo,
        packet_index: idx,
        packet_count: n,
        calories: s.calories,
        steps: s.steps,
        distance: s.distance,
      },
    ]);
  });
  return out;
};

/** Split a day's values into the first packet's share and then fixed-size chunks. */
function chunked(values: number[], firstN: number, nextN: number): number[][] {
  const chunks = [values.slice(0, firstN)];
  const rest = values.slice(firstN);
  for (let i = 0; i < rest.length; i += nextN) chunks.push(rest.slice(i, i + nextN));
  return chunks;
}

function padded(chunk: number[], width: number): number[] {
  return [...chunk, ...new Array<number>(width - chunk.length).fill(0)];
}

HANDLERS.heart_rate_history = (twin, req) => {
  const day = dayFromStart(req.day_start as number);
  if (!twin.state.hasHr(day)) return [["no_data", {}]];
  const values = twin.state.dayHr(day);
  const firstN = arrayCount(twin.codec, "heart_rate_history", "first_values", "values");
  const nextN = arrayCount(twin.codec, "heart_rate_history", "values", "values");
  const chunks = chunked(values, firstN, nextN);
  const total = 1 + chunks.length; // header counts itself
  const out: [string, FieldValues][] = [["header", { packet_count: total, interval: HR_SLOT_MINUTES }]];
  const ts = day * 86400;
  chunks.forEach((chunk, i) => {
    const p = padded(chunk, i === 0 ? firstN : nextN);
    if (i === 0) out.push(["first_values", { packet_index: 1, timestamp: ts, values: p }]);
    else out.push(["values", { packet_index: i + 1, values: p }]);
  });
  return out;
};

HANDLERS.find_device = (twin) => {
  twin.emitEvent("find_device");
  return null;
};

HANDLERS.hrv_history = (twin, req) => {
  const day = daysBack(twin.state.today(), req.day_offset as number);
  if (day === null || !twin.state.hasHrv(day)) return [["no_data", {}]];
  const values = twin.state.dayHrv(day);
  const firstN = arrayCount(twin.codec, "hrv_history", "first_values", "values");
  const nextN = arrayCount(twin.codec, "hrv_history", "values", "values");
  const chunks = chunked(values, firstN, nextN);
  // total_size: packets including the header (the spec does not define it further).
  const out: [string, FieldValues][] = [["header", { total_size: 1 + chunks.length, interval: HRV_SLOT_MINUTES }]];
  chunks.forEach((chunk, i) => {
    const p = padded(chunk, i === 0 ? firstN : nextN);
    // days_ago echoes the requested day offset (today = 0).
    if (i === 0) out.push(["first_values", { packet_index: 1, days_ago: req.day_offset, values: p }]);
    else out.push(["values", { packet_index: i + 1, values: p }]);
  });
  return out;
};

/** Today's 48 half-hour values, laid out like hrv_history (the request has no day field). */
HANDLERS.stress_history = (twin) => {
  const day = twin.state.today();
  if (!twin.state.hasStress(day)) return [["no_data", {}]];
  const values = twin.state.dayStress(day);
  const firstN = arrayCount(twin.codec, "stress_history", "first_values", "values");
  const nextN = arrayCount(twin.codec, "stress_history", "values", "values");
  const chunks = chunked(values, firstN, nextN);
  const out: [string, FieldValues][] = [
    ["header", { total_size: 1 + chunks.length, interval: STRESS_SLOT_MINUTES }],
  ];
  chunks.forEach((chunk, i) => {
    const p = padded(chunk, i === 0 ? firstN : nextN);
    if (i === 0) out.push(["first_values", { packet_index: 1, start_offset: 0, values: p }]);
    else out.push(["values", { packet_index: i + 1, values: p }]);
  });
  return out;
};

HANDLERS.touch_control = (twin, req) => {
  const mode = req.mode;
  const action = req.action;
  if ((mode !== "touch" && mode !== "gesture") || (action !== "read" && action !== "write")) {
    throw new Reject(`unsupported action ${repr(action)} or mode ${repr(mode)}`);
  }
  if (action === "write") {
    const app = req.app_type;
    const strength = req.strength as number;
    if (typeof app !== "string") throw new Reject(`unsupported app_type ${repr(app)}`);
    if (mode === "gesture" && !(strength >= 1 && strength <= 10)) {
      // the vendor guide: 1 to 10
      throw new Reject(`gesture strength ${strength} is outside 1 to 10`);
    }
    twin.state.touch[mode] = [app, mode === "gesture" ? strength : 0];
    twin.relyOnUnknown("touch_control.edge_case.answer_to_a_write");
  }
  const [app, strength] = twin.state.touch[mode] as [string, number];
  return { reserved_1: 0, reserved_2: 0, app_type: app, strength };
};

HANDLERS.device_support = (twin) => {
  const fields = (twin.codec.command("device_support").response?.fields ?? []) as readonly FieldSpec[];
  const out: FieldValues = {};
  for (const f of fields) {
    out[f.name] = Object.values(f.bits ?? {}).filter((n) => twin.state.support.has(n));
  }
  return out;
};

/** Raw bytes of a day's slots: one byte per reading, empty slots run-length coded (the spec's
 *  rule: raw 129 to 255 means raw - 128 empty slots). */
function temperatureSamples(slots: (number | null)[]): Uint8Array {
  const out: number[] = [];
  let gap = 0;
  for (const t of slots) {
    if (t === null) {
      gap += 1;
      if (gap === 127) {
        out.push(128 + gap);
        gap = 0;
      }
      continue;
    }
    if (gap) {
      out.push(128 + gap);
      gap = 0;
    }
    out.push(tempToRaw(t));
  }
  if (gap) out.push(128 + gap);
  return Uint8Array.from(out);
}

HANDLERS.temperature_history = (twin, req) => {
  const day = daysBack(twin.state.today(), req.day_offset as number);
  const slots = day !== null ? (twin.state.temp_days.get(day) ?? []) : [];
  return { day_index: req.day_offset, interval: TEMP_SLOT_MINUTES, samples: temperatureSamples(slots) };
};

/** Bytes left in a night record after the length byte, from the spec's stages field: the stage
 *  list takes `record_size` per entry and `length_adjust` is minus the fixed part. */
function sleepDayBytes(twin: Twin, nStages: number): number {
  const days = twin.codec.fieldSpec("sleep_history", "response", "days");
  const stages = (days.fields ?? []).find((f) => f.name === "stages");
  if (stages === undefined) throw new StopIteration();
  return nStages * Math.trunc(stages.record_size as number) - Math.trunc(stages.length_adjust ?? 0);
}

HANDLERS.sleep_history = (twin) => {
  const today = twin.state.today();
  const limit = daysAgoLimit(twin, "sleep_history", "days");
  const maxNights = fieldMax(twin.codec.fieldSpec("sleep_history", "response", "day_count"));
  const days: FieldValues[] = [];
  for (const night of twin.state.sleep_log) {
    const ago = reportable(today, night.day, limit); // nights outside the window are skipped
    if (ago === null || days.length >= maxNights) continue;
    const stages = night.stages.map(([name, mins]) => ({ stage: name, minutes: mins }));
    days.push({
      days_ago: ago,
      day_bytes: sleepDayBytes(twin, stages.length),
      sleep_start: night.start,
      sleep_end: night.end,
      stages,
    });
  }
  return { day_count: days.length, days };
};

HANDLERS.spo2_history = (twin) => {
  const today = twin.state.today();
  const limit = daysAgoLimit(twin, "spo2_history", "blocks");
  const blocks: FieldValues[] = [];
  const keys = [...twin.state.spo2_days.keys()].sort((a, b) => b - a);
  for (const day of keys) {
    const hours = twin.state.spo2_days.get(day) as [number, number][];
    const ago = reportable(today, day, limit); // days outside the window are skipped
    if (ago === null || !hours.some(([lo, hi]) => lo || hi)) continue;
    blocks.push({ days_ago: ago, hours: hours.map(([lo, hi]) => ({ min: lo, max: hi })) });
  }
  return { blocks };
};
