import { describe, expect, it } from "vitest";
import { backoffMs, BACKOFF_MAX_MS, MAX_OUTBOX, Outbox } from "../src/outbox";
import { HistoryStore, type StorageLike } from "../src/store";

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

const item = (n: number) => ({ id: `e${n}`, url: "https://example.com/h", payload: { n }, createdAt: n, lastError: "HTTP 500" });

describe("backoff", () => {
  it("starts at 30 s, doubles and stops at an hour", () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(3)).toBe(120_000);
    expect(backoffMs(30)).toBe(BACKOFF_MAX_MS);
  });
});

describe("Outbox", () => {
  it("queues a failed delivery and finds it due only after the backoff", () => {
    const box = new Outbox(null);
    box.add(item(1), 1000);
    expect(box.size).toBe(1);
    expect(box.due(1000)).toEqual([]);
    expect(box.due(1000 + 30_000)).toHaveLength(1);
    expect(box.due(1000, true)).toHaveLength(1); // retry now ignores the backoff
  });

  it("counts a failed retry and moves the next try out", () => {
    const box = new Outbox(null);
    box.add(item(1), 0);
    box.failed("e1", "no answer", 40_000);
    const [only] = box.list();
    expect(only?.attempts).toBe(2);
    expect(only?.lastError).toBe("no answer");
    expect(only?.nextAttemptAt).toBe(40_000 + 60_000);
  });

  it("removes a delivered item", () => {
    const box = new Outbox(null);
    box.add(item(1), 0);
    box.remove("e1");
    expect(box.size).toBe(0);
  });

  it("keeps a payload once: the same id replaces the queued copy", () => {
    const box = new Outbox(null);
    box.add(item(1), 0);
    box.add(item(1), 5);
    expect(box.size).toBe(1);
  });

  it("keeps at most 20 items, drops the oldest and counts what it dropped", () => {
    const box = new Outbox(null);
    for (let n = 1; n <= MAX_OUTBOX + 3; n++) box.add(item(n), n);
    expect(box.size).toBe(MAX_OUTBOX);
    expect(box.dropped).toBe(3);
    expect(box.list()[0]?.id).toBe("e4"); // e1 to e3 were the oldest
    expect(box.list().at(-1)?.id).toBe(`e${MAX_OUTBOX + 3}`);
  });

  it("keeps two URLs apart: size, list and due show the current one; the cap never drops the other's items", () => {
    const A = "https://a.example.test/h";
    const B = "https://b.example.test/h";
    const box = new Outbox(null);
    for (let n = 1; n <= 3; n++) box.add({ ...item(n), id: `b${n}`, url: B }, 0);
    for (let n = 1; n <= MAX_OUTBOX + 2; n++) box.add({ ...item(n), id: `a${n}`, url: A }, 0);
    box.scopeTo(A);
    expect(box.size).toBe(MAX_OUTBOX);
    expect(box.dropped).toBe(2);
    expect(box.list().every((i) => i.url === A)).toBe(true);
    expect(box.due(0, true).every((i) => i.url === A)).toBe(true);
    box.scopeTo(B);
    expect(box.size).toBe(3);
    expect(box.list().map((i) => i.id)).toEqual(["b1", "b2", "b3"]);
    box.scopeTo("https://c.example.test/h");
    expect(box.size).toBe(0);
    box.scopeTo(null);
    expect(box.size).toBe(0);
  });

  it("a removal or failed retry touches only the current URL's item, even with the same id", () => {
    const A = "https://a.example.test/h";
    const B = "https://b.example.test/h";
    const box = new Outbox(null);
    box.add({ ...item(1), url: A }, 0);
    box.add({ ...item(1), url: B }, 0);
    expect(box.size).toBe(2); // unscoped sees both: same id, different URL
    box.scopeTo(A);
    box.failed("e1", "x", 0);
    box.remove("e1");
    box.scopeTo(B);
    expect(box.list()).toHaveLength(1);
    expect(box.list()[0]?.attempts).toBe(1);
  });

  it("survives a reload, with the dropped count and the last result", () => {
    const storage = new MemoryStorage();
    const box = new Outbox(storage);
    for (let n = 1; n <= MAX_OUTBOX + 1; n++) box.add(item(n), n);
    box.record({ at: 5, ok: false, event: "workout.finished", status: 500 });
    const again = new Outbox(storage);
    expect(again.size).toBe(MAX_OUTBOX);
    expect(again.dropped).toBe(1);
    expect(again.last).toEqual({ at: 5, ok: false, event: "workout.finished", status: 500 });
  });

  it("ignores unreadable or foreign stored data, and works when storage throws", () => {
    const storage = new MemoryStorage();
    storage.setItem("outbox.v1", "{nope");
    expect(new Outbox(storage).size).toBe(0);
    storage.setItem("outbox.v1", JSON.stringify({ items: [{ nonsense: true }, { ...item(1), attempts: 1, nextAttemptAt: 0 }], dropped: "x" }));
    const box = new Outbox(storage);
    expect(box.size).toBe(1);
    expect(box.dropped).toBe(0);

    const throwing: StorageLike = {
      getItem() {
        throw new Error("blocked");
      },
      setItem() {
        throw new Error("blocked");
      },
    };
    const memory = new Outbox(throwing);
    expect(() => memory.add(item(1), 0)).not.toThrow();
    expect(memory.size).toBe(1);
  });

  it("tells listeners about every change", () => {
    const box = new Outbox(null);
    let calls = 0;
    box.onChange(() => (calls += 1));
    box.add(item(1), 0);
    box.failed("e1", "x", 1);
    box.remove("e1");
    box.record({ at: 1, ok: true, event: "x" });
    expect(calls).toBe(4);
  });
});

describe("the store holds the outbox", () => {
  it("shares its storage and reports the first outbox item after a reload", () => {
    const storage = new MemoryStorage();
    new HistoryStore(storage).outbox.add(item(1), 0);
    expect(new HistoryStore(storage).outbox.size).toBe(1);
  });

  it("addSleep returns only the nights that are new or changed", () => {
    const store = new HistoryStore(new MemoryStorage());
    const night = { daysAgo: 0, startMin: 23 * 60, endMin: 7 * 60, stages: [{ stage: "deep", minutes: 60 }] };
    const now = new Date(2026, 5, 10, 12, 0);
    expect(store.addSleep([night], now)).toEqual([night]);
    expect(store.addSleep([night], now)).toEqual([]);
    const changed = { ...night, stages: [{ stage: "deep", minutes: 80 }] };
    expect(store.addSleep([changed], now)).toEqual([changed]);
  });
});
