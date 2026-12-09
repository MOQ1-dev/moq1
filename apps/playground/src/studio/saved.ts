// Layouts saved in this browser (localStorage). They never leave it: no account, no server. Every access
// is guarded, because a private window or a locked-down browser may refuse the storage; the studio then
// says so and keeps working. What is stored is `{v: 1, items: [{id, name, savedAt, config}]}`, newest
// first, at most 20; an item that is not valid any more is skipped when reading.

export const SAVED_KEY = "moq1.studio.layouts.v1";
export const SAVED_MAX = 20;
export const SAVED_NAME_MAX = 40;

export interface SavedLayout {
  id: string;
  name: string;
  /** ISO date-time */
  savedAt: string;
  /** a moq1.app.json object (checked by fromConfig when it is opened) */
  config: unknown;
}

/** The browser's storage, or null when it refuses to hand one out. */
export function getStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

type Split = { ok: true; items: SavedLayout[]; rest: unknown[] } | { ok: false };

/** Split the stored list into valid layouts and the raw items that are not valid (kept, never shown). */
function split(storage: Pick<Storage, "getItem"> | null, valid: (config: unknown) => boolean): Split {
  if (!storage) return { ok: false };
  let raw: string | null;
  try {
    raw = storage.getItem(SAVED_KEY);
  } catch {
    return { ok: false };
  }
  if (raw === null) return { ok: true, items: [], rest: [] };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { ok: true, items: [], rest: [] };
  }
  const list = (data as { v?: unknown; items?: unknown } | null)?.items;
  if ((data as { v?: unknown } | null)?.v !== 1 || !Array.isArray(list)) return { ok: true, items: [], rest: [] };
  const items: SavedLayout[] = [];
  const rest: unknown[] = [];
  for (const it of list as Partial<SavedLayout>[]) {
    if (
      !it ||
      typeof it.id !== "string" ||
      typeof it.name !== "string" ||
      typeof it.savedAt !== "string" ||
      !Number.isFinite(Date.parse(it.savedAt)) ||
      !valid(it.config)
    ) {
      rest.push(it);
      continue;
    }
    items.push({ id: it.id, name: it.name.slice(0, SAVED_NAME_MAX), savedAt: it.savedAt, config: it.config });
  }
  return { ok: true, items: items.sort((a, b) => Date.parse(b.savedAt) - Date.parse(a.savedAt)).slice(0, SAVED_MAX), rest };
}

/** The stored layouts; `ok: false` when the storage cannot be read at all. A bad item is skipped, not fatal. */
export function readSaved(
  storage: Pick<Storage, "getItem"> | null,
  valid: (config: unknown) => boolean,
): { ok: true; items: SavedLayout[] } | { ok: false } {
  const r = split(storage, valid);
  return r.ok ? { ok: true, items: r.items } : r;
}

/**
 * Write the valid list (at most 20); false when the browser refuses. Stored items that no longer validate
 * are kept untouched behind it, so a save or a delete never throws them away.
 */
export function writeSaved(
  storage: (Pick<Storage, "setItem"> & Partial<Pick<Storage, "getItem">>) | null,
  items: readonly SavedLayout[],
  valid?: (config: unknown) => boolean,
): boolean {
  if (!storage) return false;
  try {
    const old = valid && storage.getItem ? split({ getItem: storage.getItem.bind(storage) }, valid) : null;
    const rest = old?.ok ? old.rest : [];
    storage.setItem(SAVED_KEY, JSON.stringify({ v: 1, items: [...items.slice(0, SAVED_MAX), ...rest] }));
    return true;
  } catch {
    return false;
  }
}

/** Put a new layout first; the oldest fall off past the limit. */
export function addSaved(items: readonly SavedLayout[], item: SavedLayout): { items: SavedLayout[]; dropped: boolean } {
  const all = [item, ...items];
  return { items: all.slice(0, SAVED_MAX), dropped: all.length > SAVED_MAX };
}

export function newId(): string {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}
