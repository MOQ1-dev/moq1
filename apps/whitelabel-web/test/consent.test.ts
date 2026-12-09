// The consent record: kept on this device, off until the user turns it on, withdrawable at any
// time, asked again when the notice version moves on, and never "on" when it cannot be saved.

import { describe, expect, it, vi } from "vitest";
import { CONSENT_SCHEMA, ConsentStore, MAX_LOG, NOTICE_VERSION, parseRecord, PRIVACY_KEY, type ConsentRecord } from "../src/privacy/consent";
import type { StorageLike } from "../src/store";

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

const AT = new Date("2026-12-10T09:30:00.000Z");
const stored = (s: MemoryStorage): ConsentRecord => JSON.parse(s.getItem(PRIVACY_KEY) as string) as ConsentRecord;

function make(region: "eu" | "unknown" = "unknown", storage: StorageLike | null = new MemoryStorage()) {
  return new ConsentStore(region, storage, () => AT);
}

describe("ConsentStore", () => {
  it("starts with no record: the notice is needed and sharing is off", () => {
    const c = make();
    expect(c.current).toBeNull();
    expect(c.needsNotice).toBe(true);
    expect(c.sharing()).toBe(false);
    expect(c.persistent).toBe(true);
  });

  it("the brand's region is the default; the user's pick overrides it, before and after confirming", () => {
    const c = make("eu");
    expect(c.region).toBe("eu");
    c.setRegion("br"); // not confirmed yet: kept in memory, nothing written
    expect(c.region).toBe("br");
    expect(c.current).toBeNull();
    c.acknowledge({ share: false });
    expect(c.current?.region).toBe("br");
    c.setRegion("us-ca");
    expect(c.region).toBe("us-ca");
  });

  it("acknowledging without sharing records date, version, region and an off scope", () => {
    const storage = new MemoryStorage();
    const c = make("eu", storage);
    c.acknowledge({ share: false });
    expect(c.needsNotice).toBe(false);
    expect(c.sharing()).toBe(false);
    expect(stored(storage)).toEqual({
      schema: CONSENT_SCHEMA,
      noticeVersion: NOTICE_VERSION,
      acknowledgedAt: AT.toISOString(),
      region: "eu",
      scopes: { webhook: { granted: false, at: AT.toISOString() } },
      log: [{ at: AT.toISOString(), type: "acknowledged", noticeVersion: NOTICE_VERSION, region: "eu" }],
    });
  });

  it("acknowledging with sharing turns it on and logs both steps", () => {
    const storage = new MemoryStorage();
    const c = make("eu", storage);
    c.acknowledge({ share: true });
    expect(c.sharing()).toBe(true);
    expect(stored(storage).log.map((e) => e.type)).toEqual(["acknowledged", "granted"]);
    expect(stored(storage).log[1]?.scope).toBe("webhook");
    expect(stored(storage).scopes.webhook.granted).toBe(true);
  });

  it("grant and withdraw switch sharing, log each step, and withdrawing tells the app", () => {
    const storage = new MemoryStorage();
    const c = make("unknown", storage);
    const withdrawn = vi.fn();
    c.onWithdraw(withdrawn);
    c.acknowledge({ share: false });
    c.grant();
    expect(c.sharing()).toBe(true);
    c.grant(); // already on: no second entry
    c.withdraw();
    expect(c.sharing()).toBe(false);
    expect(withdrawn).toHaveBeenCalledTimes(1);
    expect(withdrawn).toHaveBeenCalledWith("webhook");
    c.withdraw(); // already off: nothing happens
    expect(withdrawn).toHaveBeenCalledTimes(1);
    expect(stored(storage).log.map((e) => e.type)).toEqual(["acknowledged", "granted", "withdrawn"]);
    expect(new ConsentStore("unknown", storage).sharing()).toBe(false); // survives a reload
  });

  it("granting with no record at all confirms the notice too", () => {
    const c = make();
    c.grant();
    expect(c.needsNotice).toBe(false);
    expect(c.sharing()).toBe(true);
    expect(c.current?.log.map((e) => e.type)).toEqual(["acknowledged", "granted"]);
  });

  it("a region change is logged with the new region", () => {
    const c = make("eu");
    c.acknowledge({ share: false });
    c.setRegion("uk");
    c.setRegion("uk"); // same: no entry
    const log = c.current?.log ?? [];
    expect(log.map((e) => e.type)).toEqual(["acknowledged", "region-changed"]);
    expect(log[1]?.region).toBe("uk");
  });

  it("a record from an older notice version means ask again, and sharing is off until then", () => {
    const storage = new MemoryStorage();
    const old: ConsentRecord = {
      schema: CONSENT_SCHEMA,
      noticeVersion: "2020-01-01",
      acknowledgedAt: "2020-01-02T00:00:00.000Z",
      region: "eu",
      scopes: { webhook: { granted: true, at: "2020-01-02T00:00:00.000Z" } },
      log: [{ at: "2020-01-02T00:00:00.000Z", type: "granted", noticeVersion: "2020-01-01", region: "eu", scope: "webhook" }],
    };
    storage.setItem(PRIVACY_KEY, JSON.stringify(old));
    const c = new ConsentStore("unknown", storage, () => AT);
    expect(c.needsNotice).toBe(true);
    expect(c.sharing()).toBe(false); // was granted under the old notice
    expect(c.current?.noticeVersion).toBe("2020-01-01"); // still shows what was agreed
    expect(c.region).toBe("eu");

    // confirming the new notice without sharing is a withdrawal of the old grant; the old log stays
    const withdrawn = vi.fn();
    c.onWithdraw(withdrawn);
    c.acknowledge({ share: false });
    expect(c.needsNotice).toBe(false);
    expect(c.sharing()).toBe(false);
    expect(withdrawn).toHaveBeenCalledTimes(1);
    expect(stored(storage).noticeVersion).toBe(NOTICE_VERSION);
    expect(stored(storage).log.map((e) => e.type)).toEqual(["granted", "acknowledged", "withdrawn"]);
  });

  it("withdrawing works while the notice is out of date", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      PRIVACY_KEY,
      JSON.stringify({ schema: CONSENT_SCHEMA, noticeVersion: "2020-01-01", acknowledgedAt: "x", region: "eu", scopes: { webhook: { granted: true, at: "x" } }, log: [] }),
    );
    const c = new ConsentStore("unknown", storage, () => AT);
    c.withdraw();
    expect(stored(storage).scopes.webhook.granted).toBe(false);
  });

  it("the log is append-only and keeps the newest MAX_LOG entries", () => {
    const c = make();
    c.acknowledge({ share: false });
    for (let i = 0; i < MAX_LOG; i++) {
      c.grant();
      c.withdraw();
    }
    const log = c.current?.log ?? [];
    expect(log).toHaveLength(MAX_LOG);
    expect(log.at(-1)?.type).toBe("withdrawn");
  });

  it("reset forgets the record in memory without writing", () => {
    const storage = new MemoryStorage();
    const c = make("eu", storage);
    c.acknowledge({ share: true });
    const before = storage.getItem(PRIVACY_KEY);
    c.reset();
    expect(c.current).toBeNull();
    expect(c.needsNotice).toBe(true);
    expect(c.isGranted()).toBe(false);
    expect(c.region).toBe("eu"); // back to the brand's
    expect(storage.getItem(PRIVACY_KEY)).toBe(before); // removing the key is the wipe's job
  });

  describe("another tab", () => {
    it("a withdrawal made in another tab stops this one at its next send, and drops its queue", () => {
      const storage = new MemoryStorage();
      const a = new ConsentStore("unknown", storage, () => AT);
      const b = new ConsentStore("unknown", storage, () => AT);
      a.acknowledge({ share: true });
      b.sync();
      expect(b.sharing()).toBe(true);

      const dropped = vi.fn();
      const changed = vi.fn();
      b.onWithdraw(dropped);
      b.onChange(changed);
      a.withdraw(); // the user turns it off in tab A; tab B still holds the grant in memory
      expect(b.isGranted()).toBe(true); // not looked at yet
      expect(b.sharing()).toBe(false); // looked at: the stored record wins
      expect(dropped).toHaveBeenCalledTimes(1);
      expect(changed).toHaveBeenCalled();
      expect(b.sharing()).toBe(false);
      expect(dropped).toHaveBeenCalledTimes(1);
    });

    it("a delete made in another tab, or a record that cannot be read, counts as no consent", () => {
      const storage = new MemoryStorage();
      const a = new ConsentStore("unknown", storage, () => AT);
      a.acknowledge({ share: true });
      expect(a.sharing()).toBe(true);
      const dropped = vi.fn();
      a.onWithdraw(dropped);
      storage.removeItem(PRIVACY_KEY); // another tab deleted everything
      expect(a.sharing()).toBe(false);
      expect(a.needsNotice).toBe(true);
      expect(dropped).toHaveBeenCalledTimes(1);

      const b = new ConsentStore("unknown", storage, () => AT);
      b.acknowledge({ share: true });
      storage.setItem(PRIVACY_KEY, "garbage");
      expect(b.sharing()).toBe(false);

      const c = new ConsentStore("unknown", storage, () => AT);
      c.acknowledge({ share: true });
      storage.getItem = () => {
        throw new Error("blocked");
      };
      expect(c.sharing()).toBe(false);
      expect(c.persistent).toBe(false);
    });

    it("takes over a grant made elsewhere without calling it a withdrawal", () => {
      const storage = new MemoryStorage();
      const a = new ConsentStore("unknown", storage, () => AT);
      const b = new ConsentStore("unknown", storage, () => AT);
      b.acknowledge({ share: false });
      a.sync();
      expect(a.sharing()).toBe(false);
      const dropped = vi.fn();
      a.onWithdraw(dropped);
      b.grant();
      expect(a.sharing()).toBe(true);
      expect(dropped).not.toHaveBeenCalled();
    });
  });

  it("notifies listeners on every change", () => {
    const c = make();
    const changed = vi.fn();
    c.onChange(changed);
    c.acknowledge({ share: false });
    c.grant();
    c.withdraw();
    c.setRegion("uk");
    c.reset();
    expect(changed).toHaveBeenCalledTimes(5);
  });

  it("blocked or full storage: the choice lives in memory and sharing stays off", () => {
    const none = new ConsentStore("unknown", null, () => AT);
    none.acknowledge({ share: true });
    expect(none.needsNotice).toBe(false); // this page remembers it
    expect(none.persistent).toBe(false);
    expect(none.sharing()).toBe(false);

    const full: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException("full", "QuotaExceededError");
      },
    };
    const c = new ConsentStore("unknown", full, () => AT);
    c.grant();
    expect(c.persistent).toBe(false);
    expect(c.sharing()).toBe(false);

    const throwing: StorageLike = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(new ConsentStore("unknown", throwing, () => AT).needsNotice).toBe(true);
  });

  it("ignores a stored value that is not a record", () => {
    const storage = new MemoryStorage();
    for (const bad of ["not json", "[]", "null", JSON.stringify({ schema: "other" }), JSON.stringify({ schema: CONSENT_SCHEMA })]) {
      storage.setItem(PRIVACY_KEY, bad);
      expect(new ConsentStore("unknown", storage).current, bad).toBeNull();
    }
  });
});

describe("parseRecord", () => {
  it("fixes an unknown region to unknown and drops bad log entries", () => {
    const record = parseRecord({
      schema: CONSENT_SCHEMA,
      noticeVersion: NOTICE_VERSION,
      acknowledgedAt: "2026-12-10T00:00:00.000Z",
      region: "mars",
      scopes: {},
      log: [{ nope: 1 }, { at: "x", type: "granted", noticeVersion: "v" }, { at: "x", type: "hacked", noticeVersion: "v" }],
    });
    expect(record?.region).toBe("unknown");
    expect(record?.scopes.webhook.granted).toBe(false);
    expect(record?.log).toHaveLength(1);
  });
});
