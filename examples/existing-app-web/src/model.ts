// The app's own data model: workouts the user types in by hand, stored per user in localStorage.

export type Kind = "walk" | "run" | "ride" | "gym";

export interface Workout {
  id: string;
  user: string;
  kind: Kind;
  /** Calendar day the user entered, "YYYY-MM-DD" (local time). */
  day: string;
  minutes: number;
  /** Added for the band: present only on workouts recorded with a band. Older records have none. */
  band?: BandData;
}

/** Heart-rate data from a band workout, with where it came from (shape follows moq1.wellness.v1). */
export interface BandData {
  /** Average heart rate in beats per minute, or null when the band gave no reading. */
  avgBpm: number | null;
  /** Readings the average is based on. */
  samples: number;
  deviceId: string;
  /** "twin" is a simulator; "real" is a physical band. */
  source: "twin" | "real";
  /** Lowest confidence the spec gives for what the value relies on. */
  confidence: "verified" | "vendor-doc" | "community" | "unknown";
  /** Spec entries with confidence "unknown" that the value relies on. */
  unknownFields: string[];
}

const KEY = "myactivity.workouts";

function readAll(): Workout[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as Workout[]) : [];
  } catch {
    return [];
  }
}

export function workoutsOf(user: string): Workout[] {
  return readAll()
    .filter((w) => w.user === user)
    .sort((a, b) => b.day.localeCompare(a.day));
}

export function addWorkout(user: string, kind: Kind, day: string, minutes: number): Workout {
  const workout: Workout = { id: crypto.randomUUID(), user, kind, day, minutes };
  localStorage.setItem(KEY, JSON.stringify([...readAll(), workout]));
  return workout;
}

/** A workout recorded with a band: same record as addWorkout plus the band's heart-rate data. */
export function addBandWorkout(user: string, kind: Kind, day: string, minutes: number, band: BandData): Workout {
  const workout: Workout = { id: crypto.randomUUID(), user, kind, day, minutes, band };
  localStorage.setItem(KEY, JSON.stringify([...readAll(), workout]));
  return workout;
}

export function removeWorkout(id: string): void {
  localStorage.setItem(KEY, JSON.stringify(readAll().filter((w) => w.id !== id)));
}

export function totalMinutes(workouts: readonly Workout[]): number {
  return workouts.reduce((sum, w) => sum + w.minutes, 0);
}
