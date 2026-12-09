// Sensor recordings (JSONL) and a player that drives DeviceState from them. Port of
// twin/core/recordings.py.
//
// Format: line 1 is a header {"type": "header", "device", "synthetic", "session", "interval_s",
// "seed"}; every other line is a sample {"t", "heart_rate", "hrv", "spo2", "steps", "calories",
// "distance", "worn", "sleep_stage"} where steps, calories and distance are cumulative for the
// session. The header may also carry "simulated" (bool). Wellness metrics only; any other key is
// rejected.

import { floorDiv, pyMod, pyRound, repr } from "./py";
import {
  HRV_SLOT_MINUTES,
  HR_SLOTS_PER_DAY,
  HR_SLOT_MINUTES,
  STEP_SLOTS_PER_DAY,
  type DeviceState,
  type SleepNight,
  type Slot,
} from "./state";
import { dayOf, hourOf, minuteOfDay } from "./time";

export const HEADER_KEYS = ["type", "device", "synthetic", "session", "interval_s", "seed"];
// `simulated` is written by `moq1 device record`: true when the data came from the twin.
export const OPTIONAL_HEADER_KEYS = ["simulated"];
export const SAMPLE_KEYS = [
  "t",
  "heart_rate",
  "hrv",
  "spo2",
  "steps",
  "calories",
  "distance",
  "worn",
  "sleep_stage",
];
const SLEEP_STAGES = ["light", "deep", "rem", "awake", null];

/** A recording file is malformed. */
export class RecordingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecordingError";
  }
}

export interface RecordingSample {
  t: number;
  heart_rate: number;
  hrv: number;
  spo2: number;
  steps: number;
  calories: number;
  distance: number;
  worn: boolean;
  sleep_stage: string | null;
}

export interface Recording {
  header: Record<string, unknown>;
  samples: RecordingSample[];
  /** Time of the last sample, 0 when there are none. */
  readonly duration: number;
}

function sortedList(items: readonly string[]): string {
  return repr([...items].sort());
}

function keysOf(value: unknown): string[] {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && b.every((k) => a.includes(k));
}

// What Python's str.splitlines() breaks lines at.
const LINE_BREAK = new RegExp(`\\r\\n|[\\n\\r\\v\\f\\x1c-\\x1e\\x85${String.fromCharCode(8232)}${String.fromCharCode(8233)}]`);

/** Parse the text of a recording. Messages match the Python twin, except the text of a JSON
 *  syntax error, which is the JavaScript engine's. */
export function parseRecording(text: string, name = "recording"): Recording {
  const lines = text.split(LINE_BREAK).filter((ln) => ln.trim() !== "");
  if (lines.length === 0) throw new RecordingError(`${name}: empty`);
  let rows: unknown[];
  try {
    rows = lines.map((ln) => JSON.parse(ln) as unknown);
  } catch (e) {
    throw new RecordingError(`${name}: invalid JSON: ${(e as Error).message}`);
  }
  const header = rows[0];
  const samples = rows.slice(1) as RecordingSample[];
  const keys = keysOf(header);
  const allowed = [...HEADER_KEYS, ...OPTIONAL_HEADER_KEYS];
  if (
    keys.length === 0 ||
    (header as Record<string, unknown>).type !== "header" ||
    !HEADER_KEYS.every((k) => keys.includes(k)) ||
    !keys.every((k) => allowed.includes(k))
  ) {
    throw new RecordingError(
      `${name}: line 1 must be a header with keys ${sortedList(HEADER_KEYS)} ` +
        `(and optionally ${sortedList(OPTIONAL_HEADER_KEYS)})`,
    );
  }
  let last = -1.0;
  samples.forEach((s, i) => {
    const line = i + 2;
    if (!sameKeys(keysOf(s), SAMPLE_KEYS)) {
      throw new RecordingError(`${name}:${line}: sample keys must be ${sortedList(SAMPLE_KEYS)}`);
    }
    if (!SLEEP_STAGES.includes(s.sleep_stage)) {
      throw new RecordingError(`${name}:${line}: bad sleep_stage ${repr(s.sleep_stage)}`);
    }
    if (s.t < last) throw new RecordingError(`${name}:${line}: t goes backwards`);
    last = s.t;
  });
  return {
    header: header as Record<string, unknown>,
    samples,
    get duration() {
      return samples.length > 0 ? (samples[samples.length - 1] as RecordingSample).t : 0.0;
    },
  };
}

/** Applies recorded samples to a DeviceState over (scaled) time.
 *
 *  `speed` multiplies recording time (2.0 plays twice as fast). With `loop` the recording restarts
 *  at its end. Cumulative steps, calories and distance are added to the step slot of the device
 *  clock's current time; heart rate is also written to the heart-rate log. */
export class RecordingPlayer {
  startedAt: number | null = null;
  index = -1;
  finished = false;
  private prev: [number, number, number] = [0, 0, 0];
  private night: SleepNight | null = null;

  constructor(
    readonly state: DeviceState,
    readonly recording: Recording,
    readonly speed = 1.0,
    readonly loop = false,
  ) {
    if (recording.samples.length === 0) throw new RecordingError("recording has no samples");
  }

  start(now: number): void {
    this.startedAt = now;
    this.index = -1;
    this.finished = false;
    this.prev = [0, 0, 0];
    this.night = null;
  }

  /** Apply every sample due at `now`. Returns false once playback is finished. */
  update(now: number): boolean {
    if (this.startedAt === null) this.start(now);
    if (this.finished) return false;
    let elapsed = (now - (this.startedAt as number)) * this.speed;
    const dur = this.recording.duration;
    const samples = this.recording.samples;
    if (this.loop && dur > 0) {
      elapsed = pyMod(elapsed, dur);
      if (this.index >= 0 && elapsed < (samples[this.index] as RecordingSample).t) {
        this.index = -1;
        this.prev = [0, 0, 0];
      }
    }
    while (this.index + 1 < samples.length && (samples[this.index + 1] as RecordingSample).t <= elapsed) {
      this.index += 1;
      this.apply(samples[this.index] as RecordingSample);
    }
    if (!this.loop && this.index + 1 >= samples.length) this.finished = true;
    return !this.finished;
  }

  private apply(s: RecordingSample): void {
    const st = this.state;
    st.heart_rate = s.heart_rate;
    st.hrv = s.hrv;
    st.spo2 = s.spo2;
    st.sleep_stage = s.sleep_stage;
    if (!st.locked.has("worn")) st.worn = s.worn; // an active not_worn fault wins over the recording
    const now = st.clock.now();
    const cur: [number, number, number] = [s.steps, s.calories, s.distance];
    const delta = cur.map((c, i) => Math.max(0, c - (this.prev[i] as number)));
    this.prev = cur;
    if (delta.some(Boolean)) {
      const slot = st.daySlots(dayOf(now))[floorDiv(minuteOfDay(now), 15) % STEP_SLOTS_PER_DAY] as Slot;
      slot.steps = Math.min(65535, slot.steps + (delta[0] as number));
      slot.calories = Math.min(65535, slot.calories + (delta[1] as number));
      slot.distance = Math.min(65535, slot.distance + (delta[2] as number));
    }
    if (st.worn && s.heart_rate > 0) {
      const idx = floorDiv(minuteOfDay(now), HR_SLOT_MINUTES) % HR_SLOTS_PER_DAY;
      st.dayHr(dayOf(now))[idx] = s.heart_rate;
    }
    if (st.worn) this.recordHistory(s, now);
  }

  /** Feed the HRV, SpO2 and sleep logs that the history commands answer from. */
  private recordHistory(s: RecordingSample, now: number): void {
    const st = this.state;
    const day = dayOf(now);
    const minute = minuteOfDay(now);
    if (s.hrv > 0) st.dayHrv(day)[floorDiv(minute, HRV_SLOT_MINUTES)] = s.hrv;
    if (s.spo2 > 0) {
      const hours = st.daySpo2(day);
      const hour = hourOf(now);
      const [lo, hi] = hours[hour] as [number, number];
      hours[hour] = [lo === 0 ? s.spo2 : Math.min(lo, s.spo2), Math.max(hi, s.spo2)];
    }
    const stage = s.sleep_stage;
    if (stage === null) {
      this.night = null;
      return;
    }
    const mins = Math.max(1, pyRound((this.recording.header.interval_s as number) / 60));
    if (this.night === null) {
      const kept = st.sleep_log.filter((n) => n.day !== day);
      st.sleep_log.splice(0, st.sleep_log.length, ...kept);
      this.night = { day, start: minute, end: minute, stages: [] };
      st.sleep_log.unshift(this.night);
    }
    const n = this.night;
    const lastStage = n.stages[n.stages.length - 1];
    if (lastStage !== undefined && lastStage[0] === stage && lastStage[1] + mins <= 255) {
      n.stages[n.stages.length - 1] = [stage, lastStage[1] + mins];
    } else {
      n.stages.push([stage, mins]);
    }
    n.end = (n.start + n.stages.reduce((sum, [, m]) => sum + m, 0)) % (24 * 60);
  }
}
