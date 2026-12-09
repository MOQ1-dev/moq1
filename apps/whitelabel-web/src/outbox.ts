// The webhook outbox: deliveries that failed wait here and are retried later (on the next event,
// at app start, or when the user presses "retry now"). Kept in the same browser storage as the
// history, wrapped the same way: when storage is missing or full the outbox lives in memory.
//
// At most MAX_OUTBOX items are kept per webhook URL. When a new one arrives and that URL's queue is
// full, that URL's oldest is dropped and counted, so "dropped" says how many payloads were lost for
// good. Another URL's items (another brand's) are never dropped, shown or retried.

import type { StorageLike } from "./store";

export const MAX_OUTBOX = 20;
export const BACKOFF_BASE_MS = 30_000;
export const BACKOFF_MAX_MS = 3_600_000;

export interface OutboxItem {
  /** The payload's own event id: the same id on every retry, so a receiver can drop duplicates. */
  id: string;
  url: string;
  payload: unknown;
  createdAt: number;
  /** Failed attempts so far. */
  attempts: number;
  /** Not retried automatically before this time (a manual retry ignores it). */
  nextAttemptAt: number;
  lastError: string;
}

export interface DeliveryResult {
  at: number;
  ok: boolean;
  event: string;
  /** HTTP status when the server answered. */
  status?: number;
  error?: string;
}

interface Saved {
  items: OutboxItem[];
  dropped: number;
  last: DeliveryResult | null;
}

/** The localStorage key of the outbox. (The list of every key the app writes is in privacy/data.ts.) */
export const OUTBOX_KEY = "outbox.v1";
const KEY = OUTBOX_KEY;

/** Wait before the next automatic try after `attempts` failures: 30 s, doubling, at most an hour. */
export function backoffMs(attempts: number): number {
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
}

function isItem(v: unknown): v is OutboxItem {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o.id === "string" && typeof o.url === "string" && typeof o.attempts === "number" && typeof o.nextAttemptAt === "number";
}

export class Outbox {
  private items: OutboxItem[] = [];
  private droppedCount = 0;
  private lastResult: DeliveryResult | null = null;
  private listeners = new Set<() => void>();
  /** undefined: unscoped; null: no webhook; otherwise the one URL this box shows. */
  private scope: string | null | undefined = undefined;

  /** Raised by `wipe()`. A caller that started work before a delete compares it afterwards and
   *  drops its write if it changed, so a late delivery cannot bring deleted data back. */
  private epoch = 0;

  constructor(private readonly storage: StorageLike | null) {
    this.load();
  }

  get generation(): number {
    return this.epoch;
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Limit what `list`, `size`, `due`, `failed` and `remove` see to one webhook URL: a brand only
   *  ever sees its own queue, never another brand's. `null` means no webhook (nothing is seen);
   *  never calling it leaves the box unscoped. */
  scopeTo(url: string | null): void {
    this.scope = url;
  }

  /** Oldest first; only the current URL's items when scoped. */
  list(): OutboxItem[] {
    return this.items.filter((i) => this.inScope(i));
  }

  get size(): number {
    return this.list().length;
  }

  /** Payloads lost because the box was full. */
  get dropped(): number {
    return this.droppedCount;
  }

  get last(): DeliveryResult | null {
    return this.lastResult;
  }

  /** Queue a failed delivery. A payload with the same id is replaced, not queued twice. */
  add(item: Omit<OutboxItem, "attempts" | "nextAttemptAt"> & Partial<Pick<OutboxItem, "attempts" | "nextAttemptAt">>, now: number): void {
    const full: OutboxItem = { attempts: 1, nextAttemptAt: now + backoffMs(item.attempts ?? 1), ...item };
    this.items = [...this.items.filter((i) => !(i.id === full.id && i.url === full.url)), full];
    this.cap(full.url);
    this.commit();
  }

  /** A retry failed: count it and push the next automatic try further out. */
  failed(id: string, error: string, now: number): void {
    this.items = this.items.map((i) =>
      this.inScope(i) && i.id === id ? { ...i, attempts: i.attempts + 1, lastError: error, nextAttemptAt: now + backoffMs(i.attempts + 1) } : i,
    );
    this.commit();
  }

  remove(id: string): void {
    this.items = this.items.filter((i) => !(this.inScope(i) && i.id === id));
    this.commit();
  }

  /** The current URL's items whose backoff has passed (all of them when `force`). */
  due(now: number, force = false): OutboxItem[] {
    return this.list().filter((i) => force || i.nextAttemptAt <= now);
  }

  private inScope(i: OutboxItem): boolean {
    return this.scope === undefined || i.url === this.scope;
  }

  /** Keep at most MAX_OUTBOX items for one URL, dropping that URL's oldest; others are untouched. */
  private cap(url: string): void {
    let excess = this.items.filter((i) => i.url === url).length - MAX_OUTBOX;
    if (excess <= 0) return;
    this.items = this.items.filter((i) => {
      if (i.url === url && excess > 0) {
        excess -= 1;
        this.droppedCount += 1;
        return false;
      }
      return true;
    });
  }

  record(result: DeliveryResult): void {
    this.lastResult = result;
    this.commit();
  }

  clearDropped(): void {
    this.droppedCount = 0;
    this.commit();
  }

  /** Every queued item, whatever the scope (for the user's own data export). */
  all(): OutboxItem[] {
    return [...this.items];
  }

  /** Drop every queued delivery (sharing was withdrawn): nothing more is sent. The last
   *  delivery's result stays, as a record of what happened. */
  clearQueue(): void {
    this.items = [];
    this.droppedCount = 0;
    this.commit();
  }

  /** Forget everything in memory and tell listeners, without writing (the key is removed by the
   *  caller when the user deletes all their data). */
  wipe(): void {
    this.epoch += 1;
    this.items = [];
    this.droppedCount = 0;
    this.lastResult = null;
    for (const cb of [...this.listeners]) cb();
  }

  private load(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<Saved>;
      if (Array.isArray(parsed.items)) {
        this.items = parsed.items.filter(isItem);
        for (const url of new Set(this.items.map((i) => i.url))) this.cap(url);
      }
      if (typeof parsed.dropped === "number") this.droppedCount = parsed.dropped;
      if (parsed.last && typeof parsed.last === "object" && typeof (parsed.last as DeliveryResult).ok === "boolean") this.lastResult = parsed.last;
    } catch {
      // unreadable or blocked: start empty
    }
  }

  private commit(): void {
    try {
      const saved: Saved = { items: this.items, dropped: this.droppedCount, last: this.lastResult };
      this.storage?.setItem(KEY, JSON.stringify(saved));
    } catch {
      // full or blocked: the outbox keeps working in memory
    }
    for (const cb of [...this.listeners]) cb();
  }
}
