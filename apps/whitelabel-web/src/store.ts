// Local history: finished workouts and fetched sleep nights. Kept in the browser's localStorage;
// every access is wrapped, and when storage is missing, blocked or full the history lives in
// memory only and `persistent` is false (the UI says "history not saved on this browser").

import { Outbox } from "./outbox";
import type { SleepNight } from "./readings";
import type { WorkoutSummary } from "./workout";

export interface StoredWorkout {
  kind: "workout";
  id: string;
  summary: WorkoutSummary;
}

export interface StoredSleep {
  kind: "sleep";
  /** The date the night ended (local, YYYY-MM-DD): one record per night. */
  id: string;
  night: SleepNight;
  /** Start and end as timestamps, worked out from the day offset and the minutes. */
  startAt: number;
  endAt: number;
  fetchedAt: number;
}

export type StoredItem = StoredWorkout | StoredSleep;

/** The parts of the Storage API this uses. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

/** The localStorage key of the saved history. (The list of every key the app writes is in privacy/data.ts.) */
export const HISTORY_KEY = "history.v1";
const KEY = HISTORY_KEY;
const MAX_ITEMS = 200;

function dateKey(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Start and end of a night. `daysAgo` counts from the day the data was read; a start later in
 *  the day than the end means the night began the day before. */
export function nightTimes(night: SleepNight, now: Date): { startAt: number; endAt: number; id: string } {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - night.daysAgo);
  const endAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, night.endMin).getTime();
  const startDay = night.startMin > night.endMin ? new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1) : day;
  const startAt = new Date(startDay.getFullYear(), startDay.getMonth(), startDay.getDate(), 0, night.startMin).getTime();
  return { startAt, endAt, id: dateKey(day) };
}

/** The browser's localStorage, or null when it is missing or access throws. */
export function defaultStorage(): StorageLike | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // access itself can throw (blocked cookies, sandboxed frames)
  }
}

function isItem(v: unknown): v is StoredItem {
  if (typeof v !== "object" || v === null) return false;
  const o = v as { kind?: unknown; id?: unknown };
  return (o.kind === "workout" || o.kind === "sleep") && typeof o.id === "string";
}

export class HistoryStore {
  private items: StoredItem[] = [];
  private storage: StorageLike | null;
  private ok: boolean;
  private listeners = new Set<() => void>();
  /** Webhook deliveries that failed and wait for a retry (see outbox.ts). */
  readonly outbox: Outbox;

  constructor(storage?: StorageLike | null) {
    this.storage = storage === undefined ? defaultStorage() : storage;
    this.outbox = new Outbox(this.storage);
    this.ok = this.probe();
    this.load();
  }

  /** Can we write? Found out now, so the note shows before the first save. */
  private probe(): boolean {
    if (!this.storage) return false;
    try {
      this.storage.setItem(`${KEY}.probe`, "1");
      try {
        this.storage.removeItem?.(`${KEY}.probe`);
      } catch {
        // leaving the probe key behind is harmless
      }
      return true;
    } catch {
      return false;
    }
  }

  /** False when history cannot be saved on this browser (it still works until the page closes). */
  get persistent(): boolean {
    return this.ok;
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Newest first. */
  list(): StoredItem[] {
    return [...this.items].sort((a, b) => timeOf(b) - timeOf(a));
  }

  addWorkout(summary: WorkoutSummary): void {
    this.put({ kind: "workout", id: `workout-${summary.startedAt}`, summary });
  }

  /** Save fetched nights; a night already saved is replaced (same date). Returns the nights that
   *  were new or different from what was saved, so a caller can tell what really changed. */
  addSleep(nights: readonly SleepNight[], now: Date = new Date()): SleepNight[] {
    const changed: SleepNight[] = [];
    for (const night of nights) {
      const { startAt, endAt, id } = nightTimes(night, now);
      const before = this.items.find((i) => i.id === `sleep-${id}`);
      if (!before || before.kind !== "sleep" || JSON.stringify(before.night) !== JSON.stringify(night)) changed.push(night);
      this.put({ kind: "sleep", id: `sleep-${id}`, night, startAt, endAt, fetchedAt: now.getTime() }, false);
    }
    this.save();
    this.notify();
    return changed;
  }

  clear(): void {
    this.items = [];
    this.save();
    this.notify();
  }

  /** Empty the memory (history and outbox) and tell listeners, without writing anything: the
   *  storage keys are removed by the caller (privacy/data.ts `deleteAll`). */
  wipe(): void {
    this.items = [];
    this.outbox.wipe();
    this.notify();
  }

  // --- internals

  private put(item: StoredItem, save = true): void {
    this.items = [...this.items.filter((i) => i.id !== item.id), item].sort((a, b) => timeOf(b) - timeOf(a)).slice(0, MAX_ITEMS);
    if (save) {
      this.save();
      this.notify();
    }
  }

  private load(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) this.items = parsed.filter(isItem);
    } catch {
      // unreadable or blocked: start empty; whether we can write is found out on the first save
    }
  }

  private save(): void {
    if (!this.storage) {
      this.ok = false;
      return;
    }
    try {
      this.storage.setItem(KEY, JSON.stringify(this.items));
      this.ok = true;
    } catch {
      this.ok = false; // full, or blocked
    }
  }

  private notify(): void {
    for (const cb of [...this.listeners]) cb();
  }
}

function timeOf(item: StoredItem): number {
  return item.kind === "workout" ? item.summary.startedAt : item.startAt;
}
