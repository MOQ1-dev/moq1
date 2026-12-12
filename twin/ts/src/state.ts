// Device state model for the twin: sensor readings, battery, clock, settings and the per-day logs
// the history commands read. Port of twin/core/state.py. It holds no protocol bytes; the engine
// turns it into packets using the spec.
//
// Days are day numbers (see time.ts). Maps keep their insertion order like Python dicts.

import { PyRandom, floorDiv, pyRound } from "./py";
import { dayOf, hostNaiveNow, hourOf, minuteOfDay } from "./time";

export const STEP_SLOTS_PER_DAY = 96; // 15-minute slots
export const HR_SLOT_MINUTES = 5;
export const HR_SLOTS_PER_DAY = floorDiv(24 * 60, HR_SLOT_MINUTES); // 288
export const HRV_SLOT_MINUTES = 30;
export const HRV_SLOTS_PER_DAY = floorDiv(24 * 60, HRV_SLOT_MINUTES); // 48
export const STRESS_SLOT_MINUTES = 30;
export const STRESS_SLOTS_PER_DAY = floorDiv(24 * 60, STRESS_SLOT_MINUTES); // 48
export const TEMP_SLOT_MINUTES = 30; // the twin's choice; the spec only says the answer carries the interval
export const TEMP_SLOTS_PER_DAY = floorDiv(24 * 60, TEMP_SLOT_MINUTES); // 48

interface Profile {
  features: Record<string, boolean>;
  support: string[];
  touch: Record<string, [string, number]>;
  skin_temp: number;
}

// Twin-side defaults for devices that differ from the plain band, keyed by device id. These are
// simulation choices (what the twin pretends to be), not protocol facts: the protocol comes only
// from the spec. A device without an entry keeps the band defaults.
export const PROFILES: Readonly<Record<string, Profile>> = {
  "ring-qc-01": {
    features: { supports_temperature: true },
    support: [
      "touch",
      "gesture",
      "music",
      "video",
      "ebook",
      "camera",
      "phone_call",
      "game",
      "interval_spo2",
      "interval_temperature",
    ],
    touch: { touch: ["music", 0], gesture: ["camera", 5] },
    skin_temp: 33.6, // degrees C at the finger
  },
};

/** Skin temperature as a raw byte by the vendor history parser's rule (raw / 10 + 32). */
export function tempToRaw(celsius: number): number {
  return Math.max(0, Math.min(128, pyRound((celsius - 32) * 10)));
}

/** The device's wall clock: host time plus an offset, with injectable host time (naive ms). */
export class DeviceClock {
  /** Milliseconds added to the host time (what set_time changed). */
  offset = 0;
  private readonly hostNow: () => number;

  constructor(hostNow?: () => number) {
    this.hostNow = hostNow ?? hostNaiveNow;
  }

  host(): number {
    return this.hostNow();
  }

  now(): number {
    return this.hostNow() + this.offset;
  }

  set(when: number): void {
    this.offset = when - this.hostNow();
  }
}

/** Activity in one 15-minute slot. */
export class Slot {
  constructor(
    public steps = 0,
    public calories = 0,
    public distance = 0, // metres
  ) {}

  active(): boolean {
    return Boolean(this.steps || this.calories || this.distance);
  }
}

/** One recorded night: start and end in minutes after midnight, stages as [name, minutes]. */
export interface SleepNight {
  day: number;
  start: number;
  end: number;
  stages: [string, number][];
}

/** Automatic heart-rate measurement setting. */
export class HrAuto {
  enabled = true;
  interval = 60; // minutes
}

/** Daily goals. Calories are in the unit of the spec's `goals.calories` (small calories). */
export class Goals {
  steps = 8000;
  calories = 300_000; // 300 kcal times 1000
  distance = 5000; // metres
  exercise_minutes = 30;
  sleep_minutes = 480;
}

/** The wearer's profile as the twin stores it (a twin choice, not a protocol fact). */
export class WearerProfile {
  time_format = "24h";
  units = "metric";
  sex = "other";
  age = 30;
  height = 170; // cm
  weight = 65; // kg
  reserved_8 = 0;
  reserved_9 = 0;
  hr_alarm = 0;
  reserved_11 = 0;
}

/** Menstrual cycle settings. Sensitive: the twin stores and echoes them, nothing else. */
export class Menstruation {
  enabled = false;
  period_days = 6;
  cycle_days = 28;
  days_until_next = 0;
  reminder_enabled = false;
  reminder_1 = 0;
  reminder_2 = 0;
  reminder_hour = 0;
  reminder_minute = 0;
}

/** A running live measurement (heart_rate, spo2, hrv, stress, ...) the app started. */
export class LiveMeasurement {
  paused = false;
  constructor(
    public kind: string,
    public last_emit: number | null = null,
  ) {}
}

function defaultFeatures(): Record<string, boolean> {
  // Names match the flag/bool names in the spec's set_time answer.
  return {
    supports_temperature: false,
    supports_spo2: true,
    supports_hrv: true,
    supports_stress: true,
    supports_manual_heart_rate: true,
    new_sleep_protocol: false,
  };
}

export class DeviceState {
  heart_rate = 72; // bpm
  hrv = 45; // unit not stated in the spec
  spo2 = 97; // percent
  battery = 85; // percent
  charging = false;
  worn = true;
  clock: DeviceClock;
  firmware = "twin-fw-0.1.0";
  hardware = "twin-hw-1";
  hr_auto = new HrAuto();
  // Automatic measurement switches of the settings commands (default on for every measure).
  spo2_auto = true;
  stress_auto = true;
  hrv_auto = true;
  stress = 30; // 0 to 100, illustrative (the scale is unknown in the spec)
  goals = new Goals();
  profile = new WearerProfile();
  menstruation = new Menstruation();
  stress_days = new Map<number, number[]>(); // 48 half-hour values
  features: Record<string, boolean> = defaultFeatures();
  step_days = new Map<number, Slot[]>();
  hr_days = new Map<number, number[]>();
  // Reported in the steps header (spec: confidence unknown). Calories are sent as stored.
  calorie_scale_flag = false;
  sleep_stage: string | null = null; // light, deep, rem, awake; set by recordings
  sleep_log: SleepNight[] = [];
  hrv_days = new Map<number, number[]>(); // 48 half-hour values
  spo2_days = new Map<number, [number, number][]>(); // 24 (min, max)
  live = new Map<string, LiveMeasurement>();
  skin_temp = 33.6; // degrees C; only a profile with a temperature sensor answers with it
  temp_days = new Map<number, (number | null)[]>(); // 30-minute slots
  touch: Record<string, [string, number]> = { touch: ["off", 0], gesture: ["off", 0] }; // mode -> (app type, gesture strength)
  support = new Set<string>(); // names of the device_support flags that are set
  // Names of fields an active fault controls (worn, battery, charging); recordings leave them
  // alone so the fault wins.
  locked = new Set<string>();

  constructor(init: { clock?: DeviceClock } = {}) {
    this.clock = init.clock ?? new DeviceClock();
  }

  // --- time

  today(): number {
    return dayOf(this.clock.now());
  }

  // --- daily totals (today), derived from the step slots

  private todaySlots(): Slot[] {
    return this.step_days.get(this.today()) ?? [];
  }

  get steps(): number {
    return this.todaySlots().reduce((sum, s) => sum + s.steps, 0);
  }

  get calories(): number {
    return this.todaySlots().reduce((sum, s) => sum + s.calories, 0);
  }

  get distance(): number {
    return this.todaySlots().reduce((sum, s) => sum + s.distance, 0);
  }

  // --- logs

  /** The 96 slots of a day, created empty on first use. */
  daySlots(day: number): Slot[] {
    let slots = this.step_days.get(day);
    if (!slots) {
      slots = Array.from({ length: STEP_SLOTS_PER_DAY }, () => new Slot());
      this.step_days.set(day, slots);
    }
    return slots;
  }

  /** The 288 heart-rate values of a day (0 = no reading), created empty on first use. */
  dayHr(day: number): number[] {
    let values = this.hr_days.get(day);
    if (!values) {
      values = new Array<number>(HR_SLOTS_PER_DAY).fill(0);
      this.hr_days.set(day, values);
    }
    return values;
  }

  activeSlots(day: number): [number, Slot][] {
    const out: [number, Slot][] = [];
    (this.step_days.get(day) ?? []).forEach((s, i) => {
      if (s.active()) out.push([i, s]);
    });
    return out;
  }

  dayHrv(day: number): number[] {
    let values = this.hrv_days.get(day);
    if (!values) {
      values = new Array<number>(HRV_SLOTS_PER_DAY).fill(0);
      this.hrv_days.set(day, values);
    }
    return values;
  }

  daySpo2(day: number): [number, number][] {
    let hours = this.spo2_days.get(day);
    if (!hours) {
      hours = Array.from({ length: 24 }, (): [number, number] => [0, 0]);
      this.spo2_days.set(day, hours);
    }
    return hours;
  }

  dayStress(day: number): number[] {
    let values = this.stress_days.get(day);
    if (!values) {
      values = new Array<number>(STRESS_SLOTS_PER_DAY).fill(0);
      this.stress_days.set(day, values);
    }
    return values;
  }

  hasStress(day: number): boolean {
    return (this.stress_days.get(day) ?? []).some(Boolean);
  }

  hasHrv(day: number): boolean {
    return (this.hrv_days.get(day) ?? []).some(Boolean);
  }

  /** What a factory reset does: settings back to their defaults, every log and the clock offset
   *  cleared. Battery, wear, charging, firmware and the feature flags stay, and so do faults that
   *  hold fields (`locked`). */
  factoryReset(): void {
    this.hr_auto = new HrAuto();
    this.spo2_auto = this.stress_auto = this.hrv_auto = true;
    this.goals = new Goals();
    this.profile = new WearerProfile();
    this.menstruation = new Menstruation();
    this.touch = { touch: ["off", 0], gesture: ["off", 0] };
    for (const log of [
      this.step_days,
      this.hr_days,
      this.hrv_days,
      this.spo2_days,
      this.stress_days,
      this.temp_days,
    ] as Map<number, unknown>[]) {
      log.clear();
    }
    this.sleep_log.length = 0;
    this.live.clear();
    this.sleep_stage = null;
    this.clock.offset = 0;
  }

  hasHr(day: number): boolean {
    return (this.hr_days.get(day) ?? []).some(Boolean);
  }

  // --- device profile (ring)

  get skinTempRaw(): number {
    return tempToRaw(this.skin_temp);
  }

  /** Set the twin-side defaults of a device that differs from the plain band. */
  applyProfile(deviceId: string, seed = 7): void {
    const p = PROFILES[deviceId];
    if (p === undefined) return;
    Object.assign(this.features, p.features);
    this.support = new Set(p.support);
    this.touch = Object.fromEntries(Object.entries(p.touch).map(([k, v]) => [k, [...v] as [string, number]]));
    this.skin_temp = p.skin_temp;
    const rng = new PyRandom(seed);
    const now = this.clock.now();
    for (let back = 0; back < 7; back++) {
      // a week of skin temperature, today only up to now
      const slots = back ? TEMP_SLOTS_PER_DAY : floorDiv(minuteOfDay(now), TEMP_SLOT_MINUTES);
      const values: (number | null)[] = [];
      for (let i = 0; i < slots; i++) {
        values.push(rng.random() < 0.05 ? null : pyRound(this.skin_temp - 0.5 + rng.random(), 1));
      }
      this.temp_days.set(dayOf(now) - back, values);
    }
  }

  // --- seeded history

  /** Fill step slots and the heart-rate log for `days` days up to now, deterministically. Today
   *  only gets slots that have already started. Older days are complete. */
  generateHistory(seed = 1, days = 7): void {
    const rng = new PyRandom(seed);
    const now = this.clock.now();
    for (let back = 0; back < days; back++) {
      const day = dayOf(now) - back;
      const slots = this.daySlots(day);
      const hr = this.dayHr(day);
      let limitSlot = STEP_SLOTS_PER_DAY;
      let limitHr = HR_SLOTS_PER_DAY;
      if (back === 0) {
        const minutes = minuteOfDay(now);
        limitSlot = floorDiv(minutes, 15);
        limitHr = floorDiv(minutes, HR_SLOT_MINUTES);
      }
      for (let i = 0; i < limitSlot; i++) {
        const hour = floorDiv(i, 4);
        if (hour >= 7 && hour < 22 && rng.random() < 0.6) {
          const steps = rng.randint(15, 420);
          slots[i] = new Slot(steps, Math.trunc(steps * 0.04) + rng.randint(1, 6), pyRound(steps * 0.7));
        }
      }
      for (let i = 0; i < limitHr; i++) {
        const hour = floorDiv(i * HR_SLOT_MINUTES, 60);
        const base = hour < 7 ? 54 : 78;
        hr[i] = rng.random() < 0.04 ? 0 : base + rng.randint(-6, 22);
      }
      const hrv = this.dayHrv(day);
      for (let i = 0; i < floorDiv(limitHr * HR_SLOT_MINUTES, HRV_SLOT_MINUTES); i++) {
        hrv[i] = rng.randint(30, 80);
      }
      // its own generator, so adding stress left the other seeded values as they were
      const stressRng = new PyRandom(`stress-${seed}-${back}`);
      const stress = this.dayStress(day);
      for (let i = 0; i < floorDiv(limitHr * HR_SLOT_MINUTES, STRESS_SLOT_MINUTES); i++) {
        stress[i] = stressRng.randint(15, 70);
      }
      const spo2 = this.daySpo2(day);
      for (let h = 0; h < floorDiv(limitHr * HR_SLOT_MINUTES, 60); h++) {
        const low = rng.randint(94, 97);
        spo2[h] = [low, Math.min(100, low + rng.randint(1, 3))];
      }
      if (back > 0 || hourOf(now) >= 8) this.sleep_log.push(DeviceState.night(rng, day));
    }
    // Python's sort(reverse=True) keeps equal keys in their original order, like this one.
    this.sleep_log.sort((a, b) => b.day - a.day);
    this.shapeStory(seed, days);
  }

  /** Give the seeded week a story the daily scores can read (docs/scores.md): ordinary days and
   *  nights, a hard workout yesterday evening, then a short broken night. Its own generator, so
   *  the other seeded values stay as they were. Mirrors `_shape_story` in twin/core/state.py. */
  private shapeStory(seed: number, days: number): void {
    if (days < 2) return;
    const rng = new PyRandom(`story-${seed}`);
    const now = this.clock.now();
    const today = dayOf(now);
    const yesterday = today - 1;
    let hr = this.dayHr(yesterday);
    for (let i = floorDiv(17 * 60 + 30, HR_SLOT_MINUTES); i < floorDiv(19 * 60, HR_SLOT_MINUTES); i++) {
      hr[i] = rng.randint(150, 172);
    }
    const slots = this.daySlots(yesterday);
    for (let i = floorDiv(17 * 60 + 30, 15); i < floorDiv(19 * 60, 15); i++) {
      const steps = rng.randint(1900, 2300);
      slots[i] = new Slot(steps, Math.trunc(steps * 0.07), pyRound(steps * 1.1));
    }
    const night = Math.min(7 * 60, minuteOfDay(now)); // the part of last night already logged
    hr = this.dayHr(today);
    for (let i = 0; i < floorDiv(night, HR_SLOT_MINUTES); i++) {
      if (hr[i]) hr[i] = (hr[i] as number) + 6;
    }
    const hrv = this.dayHrv(today);
    for (let i = 0; i < floorDiv(night, HRV_SLOT_MINUTES); i++) {
      if (hrv[i]) hrv[i] = Math.max(1, floorDiv((hrv[i] as number) * 7, 10));
    }
    for (let k = 0; k < this.sleep_log.length; k++) {
      if ((this.sleep_log[k] as SleepNight).day !== today) continue;
      const stages: [string, number][] = [
        ["light", 25], ["deep", 20], ["light", 55], ["awake", 25], ["rem", 30],
        ["light", 45], ["awake", 20], ["deep", 15], ["light", 35], ["awake", 10],
      ];
      const start = 23 * 60 + 40 + rng.randint(0, 15); // late, the evening before
      const end = (start + stages.reduce((a, [, m]) => a + m, 0)) % (24 * 60);
      this.sleep_log[k] = { day: today, start, end, stages };
    }
  }

  private static night(rng: PyRandom, day: number): SleepNight {
    const start = rng.randint(22 * 60, 23 * 60 + 30); // evening before
    const stages: [string, number][] = [["light", rng.randint(20, 40)]];
    let total = (stages[0] as [string, number])[1];
    const cycle = ["deep", "light", "rem", "light"];
    let i = 0;
    while (total < 7 * 60) {
      const name = cycle[i % cycle.length] as string;
      const mins = rng.randint(15, 70);
      stages.push([name, mins]);
      total += mins;
      i += 1;
    }
    stages.push(["awake", rng.randint(3, 12)]);
    const end = (start + total + (stages[stages.length - 1] as [string, number])[1]) % (24 * 60);
    return { day, start, end, stages };
  }

  static seeded(seed = 1, days = 7, hostNow?: () => number): DeviceState {
    const state = new DeviceState({ clock: new DeviceClock(hostNow) });
    state.generateHistory(seed, days);
    return state;
  }
}
