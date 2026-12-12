// The user's own data: the one list of every storage key this app writes, the export of all of it
// as one JSON file, and the deletion of all of it. Exporting to a file on the user's own device is
// not sharing (it is their right of access and portability) and needs no consent.
//
// If a new feature stores something in the browser, its key goes into APP_STORAGE_KEYS: the
// delete, the export test and the source scan in test/privacy-data.test.ts all read that list.

import { HISTORY_KEY, type HistoryStore, type StorageLike } from "../store";
import { OUTBOX_KEY } from "../outbox";
import { recordsOf } from "../records";
import { TODAY_KEY } from "../today/prefs";
import { type ConsentRecord, type ConsentStore, PRIVACY_KEY } from "./consent";
import type { RegionId } from "./regions";

export const USER_DATA_SCHEMA = "moq1.user-data.v1";

/** Every localStorage key the app writes, including the probe keys that are written and removed.
 *  Nothing is stored in sessionStorage, IndexedDB, cookies or a cache. */
export const APP_STORAGE_KEYS: readonly string[] = [
  HISTORY_KEY,
  `${HISTORY_KEY}.probe`,
  OUTBOX_KEY,
  PRIVACY_KEY,
  `${PRIVACY_KEY}.probe`,
  TODAY_KEY,
];

export interface AppInfo {
  /** The brand's display name. */
  brand: string;
  /** The platform's display name. */
  platform: string;
  /** The language the interface was in. */
  language: string;
}

export interface UserData {
  schema: typeof USER_DATA_SCHEMA;
  exportedAt: string;
  app: AppInfo & { noticeVersion: string };
  region: RegionId;
  consent: ConsentRecord | null;
  history: ReturnType<typeof recordsOf>;
  /** Webhook deliveries that are queued and not sent yet. */
  webhookQueue: { id: string; url: string; createdAt: string; attempts: number; lastError: string; payload: unknown }[];
}

/** All of the user's data as an object: saved workouts and sleep (oldest first), the consent
 *  record, the region, the queued webhook deliveries and what the app can say about itself. */
export function collectUserData(
  parts: { store: HistoryStore; consent: ConsentStore; app: AppInfo; noticeVersion: string },
  exportedAt: Date = new Date(),
): UserData {
  const { workouts, sleep } = recordsOf(parts.store.list());
  return {
    schema: USER_DATA_SCHEMA,
    exportedAt: exportedAt.toISOString(),
    app: { ...parts.app, noticeVersion: parts.noticeVersion },
    region: parts.consent.region,
    consent: parts.consent.current,
    history: { workouts: workouts.reverse(), sleep: sleep.reverse() },
    webhookQueue: parts.store.outbox.all().map((i) => ({
      id: i.id,
      url: i.url,
      createdAt: new Date(i.createdAt).toISOString(),
      attempts: i.attempts,
      lastError: i.lastError,
      payload: i.payload,
    })),
  };
}

export function userDataJson(data: UserData): string {
  return `${JSON.stringify(data, null, 2)}\n`;
}

/** `<brand-slug>-data-YYYY-MM-DD.json`; the slug is lower-case letters, digits and dashes. */
export function userDataFilename(brandName: string, when: Date = new Date()): string {
  const slug =
    brandName
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "") // accents
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "app";
  return `${slug}-data-${when.toISOString().slice(0, 10)}.json`;
}

/** The part of a browser `storage` event this reads. */
export interface StorageChange {
  key: string | null;
  newValue: string | null;
}

/** Another tab changed the storage. If it removed the history or the outbox (or cleared everything,
 *  `key === null`), forget them in this tab's memory too, so this tab cannot write them back. The
 *  consent is taken over as well. A probe key being written and removed is not a delete. */
export function onStorageChange(e: StorageChange, parts: { store: HistoryStore; consent: ConsentStore }): void {
  const removed = e.key === null || (e.newValue === null && (e.key === HISTORY_KEY || e.key === OUTBOX_KEY || e.key === PRIVACY_KEY));
  if (e.key === null || e.key === PRIVACY_KEY) parts.consent.sync();
  if (removed && (e.key === null || e.key === HISTORY_KEY || e.key === OUTBOX_KEY)) parts.store.wipe();
}

/** At start: when there is no consent record at all, whatever sits in the outbox was queued by an
 *  older build (before consent existed) and must never be sent after a later opt-in. Clear it. */
export function dropLegacyOutbox(parts: { store: HistoryStore; consent: ConsentStore; storage: StorageLike | null }): void {
  if (parts.consent.current !== null) return;
  try {
    parts.storage?.removeItem?.(OUTBOX_KEY);
  } catch {
    // blocked: the memory copy below is cleared anyway
  }
  parts.store.outbox.wipe();
}

/** Remove every key the app writes and empty what is held in memory: history, outbox and the
 *  consent record. Afterwards the app is as on a first visit (the notice is shown again). */
export function deleteAll(parts: { store: HistoryStore; consent: ConsentStore; storage: StorageLike | null }): void {
  // keys first, so memory and storage agree at every step (another tab, or a late delivery, that
  // looks at the consent in between finds none)
  for (const key of APP_STORAGE_KEYS) {
    try {
      parts.storage?.removeItem?.(key);
    } catch {
      // blocked: nothing was readable either
    }
  }
  parts.store.wipe();
  parts.consent.reset();
}
