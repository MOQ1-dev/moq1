// The consent record: what the user chose, when, under which notice version and region, kept in
// this browser only (localStorage key `privacy.v1`, wrapped like the history store). Sharing in
// this app means the brand's webhook; it is off until the user turns it on, and it counts as off
// when the notice has changed since the user agreed, when there is no record, or when the record
// cannot be saved (blocked or full storage: the choice lives in memory and sharing stays off).
//
// The record carries a short append-only log (acknowledged, granted, withdrawn, region-changed)
// so there is proof of each step. Withdrawing is always possible; the app clears the webhook
// outbox when it happens (see `onWithdraw`).

import { defaultStorage, type StorageLike } from "../store";
import { parseRegion, type RegionId } from "./regions";

/** The version of the privacy notice (a date). Raise it when the notice text changes: everyone is
 *  asked again and sharing counts as off until they are. */
export const NOTICE_VERSION = "2026-12-09";

export const PRIVACY_KEY = "privacy.v1";
export const CONSENT_SCHEMA = "moq1.consent.v1";
export const MAX_LOG = 50;

export const SCOPES = ["webhook"] as const;
export type Scope = (typeof SCOPES)[number];

export type ConsentEventType = "acknowledged" | "granted" | "withdrawn" | "region-changed";
const EVENT_TYPES: readonly string[] = ["acknowledged", "granted", "withdrawn", "region-changed"];

export interface ConsentEvent {
  at: string;
  type: ConsentEventType;
  noticeVersion: string;
  region: RegionId;
  scope?: Scope;
}

export interface ConsentRecord {
  schema: typeof CONSENT_SCHEMA;
  /** The notice version the user saw when they last confirmed. */
  noticeVersion: string;
  /** When the user last confirmed the notice (ISO 8601). */
  acknowledgedAt: string;
  region: RegionId;
  scopes: { webhook: { granted: boolean; at: string } };
  /** Oldest first, at most MAX_LOG entries. */
  log: ConsentEvent[];
}

function isEvent(v: unknown): v is ConsentEvent {
  if (typeof v !== "object" || v === null) return false;
  const o = v as Record<string, unknown>;
  return typeof o.at === "string" && typeof o.type === "string" && EVENT_TYPES.includes(o.type) && typeof o.noticeVersion === "string";
}

/** A stored record, or null when it is missing or not a record we wrote. */
export function parseRecord(raw: unknown): ConsentRecord | null {
  if (typeof raw !== "object" || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const webhook = (o.scopes as { webhook?: { granted?: unknown; at?: unknown } } | undefined)?.webhook;
  if (o.schema !== CONSENT_SCHEMA || typeof o.noticeVersion !== "string" || typeof o.acknowledgedAt !== "string") return null;
  return {
    schema: CONSENT_SCHEMA,
    noticeVersion: o.noticeVersion,
    acknowledgedAt: o.acknowledgedAt,
    region: parseRegion(o.region),
    scopes: { webhook: { granted: webhook?.granted === true, at: typeof webhook?.at === "string" ? webhook.at : o.acknowledgedAt } },
    log: Array.isArray(o.log) ? o.log.filter(isEvent).slice(-MAX_LOG) : [],
  };
}

export class ConsentStore {
  private record: ConsentRecord | null = null;
  /** A region picked before any record exists (in memory only). */
  private pending: RegionId | null = null;
  private ok: boolean;
  private readonly storage: StorageLike | null;
  private readonly listeners = new Set<() => void>();
  private readonly withdrawListeners = new Set<(scope: Scope) => void>();

  /** `brandRegion` is the default region (from brand.json) until the user picks one. */
  constructor(
    private readonly brandRegion: RegionId = "unknown",
    storage?: StorageLike | null,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.storage = storage === undefined ? defaultStorage() : storage;
    this.ok = this.probe();
    this.load();
  }

  // --- reading

  /** The notice the user confirmed is out of date or was never confirmed: ask again. */
  get needsNotice(): boolean {
    return this.record === null || this.record.noticeVersion < NOTICE_VERSION;
  }

  /** The record as stored (null when none). An old version is still returned: it shows what was agreed. */
  get current(): ConsentRecord | null {
    return this.record;
  }

  /** False when the choice cannot be saved on this browser: it lives in memory and sharing stays off. */
  get persistent(): boolean {
    return this.ok;
  }

  /** The region in force: the user's choice, else a pick not yet confirmed, else the brand's. */
  get region(): RegionId {
    return this.record?.region ?? this.pending ?? this.brandRegion;
  }

  /** May data be shared for this scope right now? Needs a current record, the user's yes, and
   *  a record that is really kept. */
  sharing(scope: Scope = "webhook"): boolean {
    this.sync(); // another tab may have withdrawn or deleted since: the stored record is the truth
    return this.granted(scope);
  }

  /** The same answer without looking at the storage again (for drawing the screen: no side effects). */
  isGranted(scope: Scope = "webhook"): boolean {
    return this.granted(scope);
  }

  private granted(scope: Scope): boolean {
    return this.ok && !this.needsNotice && this.record?.scopes[scope].granted === true;
  }

  /** Take over what another tab of this app has written to the record (a withdrawal, a delete,
   *  a region change), so a stale page never keeps sharing after the user said stop. Fails closed:
   *  a record that is missing or cannot be read counts as no consent. Called on every `sharing()`
   *  and when the browser reports a change to the storage. */
  sync(): void {
    if (!this.storage || !this.ok) return;
    let raw: string | null;
    try {
      raw = this.storage.getItem(PRIVACY_KEY);
    } catch {
      this.ok = false; // unreadable: sharing is off until a save works again
      return;
    }
    let next: ConsentRecord | null = null;
    try {
      if (raw) next = parseRecord(JSON.parse(raw));
    } catch {
      next = null;
    }
    if (JSON.stringify(next) === JSON.stringify(this.record)) return;
    const was = this.granted("webhook");
    this.record = next;
    this.notify();
    if (was && !this.granted("webhook")) this.fireWithdraw("webhook");
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Called after a scope is withdrawn, so the app can drop what was queued for it. */
  onWithdraw(cb: (scope: Scope) => void): () => void {
    this.withdrawListeners.add(cb);
    return () => this.withdrawListeners.delete(cb);
  }

  // --- changing

  /** The user confirmed the notice (first run, or again after the notice changed), with their
   *  choice for sharing. Earlier log entries are kept. */
  acknowledge(options: { region?: RegionId; share: boolean }): void {
    const at = this.stamp();
    const region = options.region ?? this.region;
    const log = [...(this.record?.log ?? [])];
    log.push(this.event("acknowledged", at, region));
    if (options.share) log.push(this.event("granted", at, region, "webhook"));
    else if (this.record?.scopes.webhook.granted) log.push(this.event("withdrawn", at, region, "webhook"));
    const wasGranted = this.record?.scopes.webhook.granted === true;
    this.record = {
      schema: CONSENT_SCHEMA,
      noticeVersion: NOTICE_VERSION,
      acknowledgedAt: at,
      region,
      scopes: { webhook: { granted: options.share, at } },
      log: log.slice(-MAX_LOG),
    };
    this.pending = null;
    this.save();
    this.notify();
    if (wasGranted && !options.share) this.fireWithdraw("webhook");
  }

  /** Turn sharing on. With no current record this also records the confirmation of the notice. */
  grant(scope: Scope = "webhook"): void {
    if (this.needsNotice) {
      this.acknowledge({ share: scope === "webhook" });
      return;
    }
    const record = this.record as ConsentRecord;
    if (record.scopes[scope].granted) return;
    const at = this.stamp();
    this.update({ ...record, scopes: { ...record.scopes, [scope]: { granted: true, at } } }, this.event("granted", at, record.region, scope));
  }

  /** Turn sharing off. Always possible, also when the notice is out of date. */
  withdraw(scope: Scope = "webhook"): void {
    const record = this.record;
    if (!record?.scopes[scope].granted) return;
    const at = this.stamp();
    this.update({ ...record, scopes: { ...record.scopes, [scope]: { granted: false, at } } }, this.event("withdrawn", at, record.region, scope));
    this.fireWithdraw(scope);
  }

  setRegion(region: RegionId): void {
    if (region === this.region) return;
    const record = this.record;
    if (!record) {
      this.pending = region;
      this.notify();
      return;
    }
    this.update({ ...record, region }, this.event("region-changed", this.stamp(), region));
  }

  /** Forget everything in memory (the keys are removed by the wipe). No write happens. */
  reset(): void {
    this.record = null;
    this.pending = null;
    this.notify();
  }

  // --- internals

  private stamp(): string {
    return this.now().toISOString();
  }

  private event(type: ConsentEventType, at: string, region: RegionId, scope?: Scope): ConsentEvent {
    return { at, type, noticeVersion: NOTICE_VERSION, region, ...(scope ? { scope } : {}) };
  }

  private update(next: ConsentRecord, event: ConsentEvent): void {
    this.record = { ...next, log: [...next.log, event].slice(-MAX_LOG) };
    this.save();
    this.notify();
  }

  private probe(): boolean {
    if (!this.storage) return false;
    try {
      this.storage.setItem(`${PRIVACY_KEY}.probe`, "1");
      try {
        this.storage.removeItem?.(`${PRIVACY_KEY}.probe`);
      } catch {
        // leaving the probe key behind is harmless
      }
      return true;
    } catch {
      return false;
    }
  }

  private load(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(PRIVACY_KEY);
      if (raw) this.record = parseRecord(JSON.parse(raw));
    } catch {
      // unreadable or blocked: no record, the user is asked
    }
  }

  private save(): void {
    if (!this.storage || !this.record) {
      this.ok = false;
      return;
    }
    try {
      this.storage.setItem(PRIVACY_KEY, JSON.stringify(this.record));
      this.ok = true;
    } catch {
      this.ok = false; // full, or blocked: the record stays in memory and sharing is off
    }
  }

  private notify(): void {
    for (const cb of [...this.listeners]) cb();
  }

  private fireWithdraw(scope: Scope): void {
    for (const cb of [...this.withdrawListeners]) cb(scope);
  }
}
