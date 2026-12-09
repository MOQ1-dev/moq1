// The user's own data: the one list of storage keys, the export of everything as one JSON file, and
// the deletion of everything. Plus a source scan so a new key cannot slip past the delete.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { HISTORY_KEY, HistoryStore, type StorageLike } from "../src/store";
import { OUTBOX_KEY } from "../src/outbox";
import { ConsentStore, PRIVACY_KEY } from "../src/privacy/consent";
import { APP_STORAGE_KEYS, collectUserData, deleteAll, dropLegacyOutbox, onStorageChange, USER_DATA_SCHEMA, userDataFilename, userDataJson } from "../src/privacy/data";
import { WebhookClient } from "../src/webhook";
import type { WorkoutSummary } from "../src/workout";

class MemoryStorage implements StorageLike {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

const START = Date.UTC(2026, 11, 9, 8, 0, 0);
const workout: WorkoutSummary = {
  startedAt: START,
  endedAt: START + 61_000,
  durationMs: 61_000,
  activeMs: 58_400,
  avgHr: 128,
  maxHrSeen: 171,
  samples: 55,
  zoneMs: [1000, 20_000, 30_000, 7000, 0, 0],
  steps: 90,
  gaps: [],
  maxHr: 185,
};
const night = { daysAgo: 0, startMin: 23 * 60, endMin: 7 * 60, stages: [{ stage: "deep", minutes: 90 }, { stage: "light", minutes: 30 }] };

/** A store with a workout, a sleep night and one queued delivery, and a consent record. */
function filled() {
  const storage = new MemoryStorage();
  const store = new HistoryStore(storage);
  store.addWorkout(workout);
  store.addSleep([night], new Date(2026, 11, 9, 12));
  store.outbox.add({ id: "workout.finished:1", url: "https://hooks.example.test/in", payload: { event: "workout.finished" }, createdAt: START, lastError: "HTTP 500" }, START);
  const consent = new ConsentStore("eu", storage, () => new Date("2026-12-09T10:00:00.000Z"));
  consent.acknowledge({ share: true });
  return { storage, store, consent };
}

describe("APP_STORAGE_KEYS", () => {
  it("lists the history, the outbox and the consent keys (and their probes)", () => {
    expect(APP_STORAGE_KEYS).toContain(HISTORY_KEY);
    expect(APP_STORAGE_KEYS).toContain(OUTBOX_KEY);
    expect(APP_STORAGE_KEYS).toContain(PRIVACY_KEY);
    expect(APP_STORAGE_KEYS).toContain(`${HISTORY_KEY}.probe`);
    expect(new Set(APP_STORAGE_KEYS).size).toBe(APP_STORAGE_KEYS.length);
  });

  it("covers every key the app really writes", () => {
    const { storage } = filled();
    const written = new Set<string>();
    const spy: StorageLike = { getItem: (k) => storage.getItem(k), setItem: (k, v) => (written.add(k), storage.setItem(k, v)), removeItem: (k) => storage.removeItem(k) };
    const store = new HistoryStore(spy);
    store.addWorkout(workout);
    store.addSleep([night]);
    store.outbox.add({ id: "x", url: "https://hooks.example.test/in", payload: {}, createdAt: 0, lastError: "e" }, 0);
    store.outbox.record({ at: 0, ok: true, event: "e" });
    const consent = new ConsentStore("unknown", spy);
    consent.acknowledge({ share: true });
    consent.withdraw();
    expect(written.size).toBeGreaterThan(3);
    for (const key of written) expect(APP_STORAGE_KEYS, key).toContain(key);
  });
});

describe("export all my data", () => {
  it("is one JSON document: history, consent, region, queued deliveries and the app's own info", () => {
    const { store, consent } = filled();
    const data = collectUserData({ store, consent, app: { brand: "Acme Band", platform: "MOQ1.dev", language: "en" }, noticeVersion: "2026-12-09" }, new Date("2026-12-09T11:00:00.000Z"));
    expect(data.schema).toBe(USER_DATA_SCHEMA);
    expect(USER_DATA_SCHEMA).toBe("moq1.user-data.v1");
    expect(data.exportedAt).toBe("2026-12-09T11:00:00.000Z");
    expect(data.app).toEqual({ brand: "Acme Band", platform: "MOQ1.dev", language: "en", noticeVersion: "2026-12-09" });
    expect(data.region).toBe("eu");
    expect(data.consent?.scopes.webhook.granted).toBe(true);
    expect(data.consent?.acknowledgedAt).toBe("2026-12-09T10:00:00.000Z");
    expect(data.history.workouts).toHaveLength(1);
    expect(data.history.workouts[0]).toMatchObject({ startedAt: "2026-12-09T08:00:00.000Z", durationSec: 61, maxHrSeen: 171, steps: 90 });
    expect(data.history.sleep).toHaveLength(1);
    expect(data.history.sleep[0]).toMatchObject({ date: "2026-12-09", totalMinutes: 120 });
    expect(data.webhookQueue).toHaveLength(1);
    expect(data.webhookQueue[0]).toMatchObject({ id: "workout.finished:1", url: "https://hooks.example.test/in", attempts: 1, lastError: "HTTP 500" });
  });

  it("is valid JSON text with a trailing newline, and holds nothing when nothing was saved", () => {
    const store = new HistoryStore(new MemoryStorage());
    const consent = new ConsentStore("unknown", new MemoryStorage());
    const text = userDataJson(collectUserData({ store, consent, app: { brand: "x", platform: "p", language: "fr" }, noticeVersion: "v" }));
    expect(text.endsWith("\n")).toBe(true);
    const doc = JSON.parse(text);
    expect(doc.consent).toBeNull();
    expect(doc.region).toBe("unknown");
    expect(doc.history).toEqual({ workouts: [], sleep: [] });
    expect(doc.webhookQueue).toEqual([]);
  });

  it("includes queued deliveries of any brand, not only the current one", () => {
    const { store, consent } = filled();
    store.outbox.scopeTo("https://other.example.test/in"); // another brand is showing
    store.outbox.add({ id: "b", url: "https://other.example.test/in", payload: {}, createdAt: START, lastError: "e" }, START);
    const data = collectUserData({ store, consent, app: { brand: "x", platform: "p", language: "en" }, noticeVersion: "v" });
    expect(data.webhookQueue.map((i) => i.id).sort()).toEqual(["b", "workout.finished:1"]);
  });

  it("is named <brand-slug>-data-YYYY-MM-DD.json", () => {
    const day = new Date("2026-12-09T23:59:00.000Z");
    expect(userDataFilename("peak pulse gyms", day)).toBe("peak-pulse-gyms-data-2026-12-09.json");
    expect(userDataFilename("Évènement / Test!", day)).toBe("evenement-test-data-2026-12-09.json");
    expect(userDataFilename("***", day)).toBe("app-data-2026-12-09.json");
  });
});

describe("delete all my data", () => {
  it("removes every key, empties the store and the outbox, and forgets the consent", () => {
    const { storage, store, consent } = filled();
    expect([...storage.data.keys()].sort()).toEqual([HISTORY_KEY, OUTBOX_KEY, PRIVACY_KEY].sort());
    const seen = { history: 0, consent: 0 };
    store.onChange(() => (seen.history += 1));
    consent.onChange(() => (seen.consent += 1));

    deleteAll({ store, consent, storage });

    expect([...storage.data.keys()]).toEqual([]); // nothing left, not even an empty value
    expect(store.list()).toEqual([]);
    expect(store.outbox.all()).toEqual([]);
    expect(store.outbox.last).toBeNull();
    expect(consent.current).toBeNull();
    expect(consent.needsNotice).toBe(true);
    expect(consent.sharing()).toBe(false);
    expect(seen.history).toBeGreaterThan(0);
    expect(seen.consent).toBeGreaterThan(0);
    // a fresh start finds nothing
    expect(new HistoryStore(storage).list()).toEqual([]);
    expect(new ConsentStore("eu", storage).needsNotice).toBe(true);
  });

  it("works with blocked storage and with none", () => {
    const { store, consent } = filled();
    const blocked: StorageLike = {
      getItem: () => null,
      setItem: () => undefined,
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(() => deleteAll({ store, consent, storage: blocked })).not.toThrow();
    expect(store.list()).toEqual([]);
    const second = filled();
    expect(() => deleteAll({ store: second.store, consent: second.consent, storage: null })).not.toThrow();
    expect(second.consent.current).toBeNull();
  });
});

describe("another tab deletes", () => {
  it("a storage event removing the history, the outbox or everything wipes this tab's memory", () => {
    for (const change of [
      { key: HISTORY_KEY, newValue: null },
      { key: OUTBOX_KEY, newValue: null },
      { key: null, newValue: null },
    ]) {
      const { store, consent } = filled();
      let notified = 0;
      store.onChange(() => (notified += 1));
      onStorageChange(change, { store, consent });
      expect(store.list(), String(change.key)).toEqual([]);
      expect(store.outbox.all()).toEqual([]);
      expect(notified).toBeGreaterThan(0);
    }
  });

  it("a write by another tab, or the probe key coming and going, leaves memory alone", () => {
    const { store, consent } = filled();
    onStorageChange({ key: HISTORY_KEY, newValue: "[]" }, { store, consent });
    onStorageChange({ key: `${HISTORY_KEY}.probe`, newValue: null }, { store, consent });
    onStorageChange({ key: "unrelated", newValue: null }, { store, consent });
    expect(store.list()).toHaveLength(2);
    expect(store.outbox.all()).toHaveLength(1);
  });

  it("a removed consent record is taken over too", () => {
    const { storage, store, consent } = filled();
    storage.removeItem(PRIVACY_KEY);
    onStorageChange({ key: PRIVACY_KEY, newValue: null }, { store, consent });
    expect(consent.isGranted()).toBe(false);
    expect(store.list()).toHaveLength(2); // the history stays: only the consent was removed
  });
});

describe("outbox left by an older build", () => {
  it("is cleared at start when there is no consent record, in storage and in memory", () => {
    const storage = new MemoryStorage();
    new HistoryStore(storage).outbox.add({ id: "old", url: "https://hooks.example.test/in", payload: {}, createdAt: 0, lastError: "e" }, 0);
    expect(storage.data.has(OUTBOX_KEY)).toBe(true);
    const store = new HistoryStore(storage);
    const consent = new ConsentStore("eu", storage);
    expect(store.outbox.all()).toHaveLength(1);
    dropLegacyOutbox({ store, consent, storage });
    expect(storage.data.has(OUTBOX_KEY)).toBe(false);
    expect(store.outbox.all()).toEqual([]);
    // opting in later finds nothing to send
    consent.acknowledge({ share: true });
    expect(store.outbox.all()).toEqual([]);
    expect(new HistoryStore(storage).outbox.all()).toEqual([]);
  });

  it("keeps the outbox when a consent record exists", () => {
    const { storage, store, consent } = filled();
    dropLegacyOutbox({ store, consent, storage });
    expect(store.outbox.all()).toHaveLength(1);
    expect(storage.data.has(OUTBOX_KEY)).toBe(true);
  });
});

describe("delete while a delivery is in flight", () => {
  it("leaves no app key in storage after the request settles", async () => {
    const { storage, store, consent } = filled();
    let finish: (r: { ok: boolean; status: number }) => void = () => undefined;
    const pending = new Promise<{ ok: boolean; status: number }>((resolve) => (finish = resolve));
    const client = new WebhookClient({
      config: { url: "https://hooks.example.test/in", events: ["workout.finished"] },
      outbox: store.outbox,
      fetch: () => pending,
      gate: () => true, // the worst case: the gate would still allow the write
    });
    const done = client.workoutFinished(workout, { id: "d", platform: "p" });
    await new Promise((resolve) => setTimeout(resolve, 0)); // the request is out
    deleteAll({ store, consent, storage });
    finish({ ok: false, status: 500 });
    await done;
    expect([...storage.data.keys()]).toEqual([]);
    expect(store.outbox.all()).toEqual([]);
    expect(store.outbox.last).toBeNull();
  });
});

// --- source scan: nothing writes to the browser outside the wrapped storage

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

describe("source scan", () => {
  // comments may talk about storage; only code counts
  const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  const sources = files(SRC)
    .filter((f) => f.endsWith(".ts"))
    .map((file) => ({ file: path.relative(SRC, file).split(path.sep).join("/"), text: code(readFileSync(file, "utf8")) }));

  it("only store.ts reaches for the browser's storage; sessionStorage, IndexedDB, cookies and caches are not used", () => {
    const direct = sources.filter((s) => /\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie|\bcaches\./.test(s.text)).map((s) => s.file);
    expect(direct).toEqual(["store.ts"]);
  });

  it("every storage key literal in src is in APP_STORAGE_KEYS", () => {
    const keys = sources.flatMap((s) => [...s.text.matchAll(/(?:const|export const) (?:KEY|[A-Z_]*_KEY) = "([^"]+)"/g)].map((m) => m[1] as string));
    expect(keys.length).toBeGreaterThanOrEqual(3);
    for (const key of keys) expect(APP_STORAGE_KEYS, key).toContain(key);
  });
});
