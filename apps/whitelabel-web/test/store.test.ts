import { describe, expect, it } from "vitest";
import { HistoryStore, nightTimes, type StorageLike } from "../src/store";
import type { WorkoutSummary } from "../src/workout";

function summary(startedAt: number): WorkoutSummary {
  return {
    startedAt,
    endedAt: startedAt + 60_000,
    durationMs: 60_000,
    activeMs: 60_000,
    avgHr: 100,
    maxHrSeen: 120,
    samples: 5,
    zoneMs: [0, 0, 0, 0, 0, 0],
    steps: null,
    gaps: [],
    maxHr: 190,
  };
}

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

const throwing: StorageLike = {
  getItem() {
    throw new Error("blocked");
  },
  setItem() {
    throw new Error("blocked");
  },
};

describe("HistoryStore with working storage", () => {
  it("saves, lists newest first and reloads", () => {
    const storage = new MemoryStorage();
    const store = new HistoryStore(storage);
    expect(store.persistent).toBe(true);
    store.addWorkout(summary(1000));
    store.addWorkout(summary(5000));
    expect(store.list().map((i) => i.id)).toEqual(["workout-5000", "workout-1000"]);
    const again = new HistoryStore(storage);
    expect(again.list()).toHaveLength(2);
  });

  it("replaces a record with the same id and tells listeners", () => {
    const store = new HistoryStore(new MemoryStorage());
    let calls = 0;
    store.onChange(() => (calls += 1));
    store.addWorkout(summary(1000));
    store.addWorkout(summary(1000));
    expect(store.list()).toHaveLength(1);
    expect(calls).toBe(2);
  });

  it("ignores unreadable or foreign stored data", () => {
    const storage = new MemoryStorage();
    storage.setItem("history.v1", "{not json");
    expect(new HistoryStore(storage).list()).toEqual([]);
    storage.setItem("history.v1", JSON.stringify([{ kind: "other", id: "x" }, { kind: "workout", id: "w", summary: summary(1) }]));
    expect(new HistoryStore(storage).list()).toHaveLength(1);
  });

  it("leaves no probe key behind, also when removing it fails", () => {
    const storage = new MemoryStorage();
    expect(new HistoryStore(storage).persistent).toBe(true);
    expect([...storage.data.keys()].filter((k) => k.includes("probe"))).toEqual([]);

    const stubborn = new MemoryStorage();
    stubborn.removeItem = () => {
      throw new Error("blocked");
    };
    expect(new HistoryStore(stubborn).persistent).toBe(true);
  });

  it("clears", () => {
    const store = new HistoryStore(new MemoryStorage());
    store.addWorkout(summary(1000));
    store.clear();
    expect(store.list()).toEqual([]);
  });

  it("stores a sleep night once per date", () => {
    const store = new HistoryStore(new MemoryStorage());
    const night = { daysAgo: 0, startMin: 23 * 60, endMin: 7 * 60, stages: [{ stage: 1, minutes: 60 }] };
    const now = new Date(2026, 5, 10, 12, 0);
    store.addSleep([night as never], now);
    store.addSleep([night as never], now);
    expect(store.list()).toHaveLength(1);
  });
});

describe("HistoryStore with failing storage", () => {
  it("does not crash when every access throws, and keeps history in memory", () => {
    const store = new HistoryStore(throwing);
    expect(store.persistent).toBe(false);
    expect(() => store.addWorkout(summary(1000))).not.toThrow();
    expect(store.list()).toHaveLength(1);
    expect(store.persistent).toBe(false);
    expect(() => store.clear()).not.toThrow();
  });

  it("works with no storage at all", () => {
    const store = new HistoryStore(null);
    expect(store.persistent).toBe(false);
    store.addWorkout(summary(1000));
    expect(store.list()).toHaveLength(1);
  });

  it("notes when storage turns full after it worked", () => {
    const storage = new MemoryStorage();
    const store = new HistoryStore(storage);
    storage.setItem = () => {
      throw new Error("quota");
    };
    store.addWorkout(summary(1000));
    expect(store.persistent).toBe(false);
    expect(store.list()).toHaveLength(1);
  });
});

describe("nightTimes", () => {
  it("starts the evening before when the start is later than the end", () => {
    const now = new Date(2026, 5, 10, 12, 0);
    const { startAt, endAt, id } = nightTimes({ daysAgo: 0, startMin: 23 * 60, endMin: 7 * 60, stages: [] }, now);
    expect(id).toBe("2026-06-10");
    expect(new Date(endAt).getHours()).toBe(7);
    expect(new Date(startAt).getDate()).toBe(9);
    expect(new Date(startAt).getHours()).toBe(23);
  });
  it("counts days back", () => {
    const now = new Date(2026, 5, 10, 12, 0);
    expect(nightTimes({ daysAgo: 2, startMin: 60, endMin: 400, stages: [] }, now).id).toBe("2026-06-08");
  });
});
