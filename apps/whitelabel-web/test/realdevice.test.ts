// The rules for switching to a real device: when the control is offered (and why not), when the app
// goes back to the twin, what the banners say about it, and what the notice names.

import { afterEach, describe, expect, it } from "vitest";
import { computeBanners } from "../src/banners";
import { DICTIONARIES, LANGS, setLang, t } from "../src/i18n";
import { fallbackOf, realSupport } from "../src/realdevice";
import { readItems } from "../src/real-notice";

afterEach(() => setLang("en", { persist: false }));

describe("realSupport", () => {
  const bluetooth = { requestDevice: () => Promise.resolve() };

  it("offers the control where web bluetooth exists in a secure context", () => {
    expect(realSupport({ bluetooth, secure: true })).toBe("yes");
    // node and other hosts that do not report a secure context at all: judged by the API alone
    expect(realSupport({ bluetooth, secure: undefined })).toBe("yes");
  });

  it("says the browser has no web bluetooth when navigator.bluetooth is missing or not usable", () => {
    expect(realSupport({ bluetooth: undefined, secure: true })).toBe("no-bluetooth");
    expect(realSupport({ bluetooth: null, secure: true })).toBe("no-bluetooth");
    expect(realSupport({ bluetooth: {}, secure: true })).toBe("no-bluetooth");
  });

  it("gives the secure-context reason first, because an insecure page has no navigator.bluetooth either", () => {
    expect(realSupport({ bluetooth: undefined, secure: false })).toBe("insecure");
    expect(realSupport({ bluetooth, secure: false })).toBe("insecure");
  });
});

describe("fallbackOf", () => {
  const state = (over: Partial<Parameters<typeof fallbackOf>[0]>) => ({ status: "failed" as const, attempt: 0, ...over });

  it("does nothing while the link is being made, is up, or is being tried again", () => {
    for (const status of ["idle", "connecting", "connected", "reconnecting", "disconnected"] as const) {
      expect(fallbackOf({ status, attempt: 1 }, true), status).toBeNull();
      expect(fallbackOf({ status, attempt: 0 }, false), status).toBeNull();
    }
  });

  it("goes back quietly when the chooser was closed", () => {
    expect(fallbackOf(state({ failure: "cancelled" }), false)).toEqual({ reason: "cancelled" });
  });

  it("goes back with a warning when the link could not be made", () => {
    expect(fallbackOf(state({ failure: "denied", reason: "blocked" }), false)).toEqual({ reason: "failed", detail: "blocked" });
    expect(fallbackOf(state({ failure: "gatt" }), false)).toEqual({ reason: "failed" });
    expect(fallbackOf(state({ failure: "unsupported", reason: "" }), false)).toEqual({ reason: "failed" });
  });

  it("calls it a lost link when the link had been up and the reconnect attempts gave up", () => {
    expect(fallbackOf(state({ failure: "gatt", reason: "the band disconnected" }), true)).toEqual({
      reason: "lost",
      detail: "the band disconnected",
    });
  });
});

describe("banners after a fallback", () => {
  it("a closed chooser is an info note with a way to try again", () => {
    const [b] = computeBanners({ fallback: { reason: "cancelled" } });
    expect(b).toMatchObject({ id: "real-cancelled", level: "info", tryReal: true });
    expect(b?.text).toBe(t("real.fallback.cancelled"));
  });

  it("a failed or lost link is a warning with a way to try again", () => {
    expect(computeBanners({ fallback: { reason: "failed" } })[0]).toMatchObject({ id: "real-failed", level: "warning", tryReal: true });
    const lost = computeBanners({ fallback: { reason: "lost" } })[0];
    expect(lost).toMatchObject({ id: "real-lost", level: "warning", tryReal: true });
    expect(lost?.text).toBe(t("real.fallback.lost"));
  });

  it("on a real device with unverified fields it says the values are to be checked there", () => {
    expect(computeBanners({ realDevice: { unverified: true } }).map((b) => b.id)).toEqual(["real-check"]);
    expect(computeBanners({ realDevice: { unverified: false } })).toEqual([]);
    expect(computeBanners({})).toEqual([]);
  });

  it("every one of these texts exists in every language and differs from the English", () => {
    const keys = ["real.fallback.cancelled", "real.fallback.failed", "real.fallback.lost", "real.check", "real.tryAgain"] as const;
    for (const code of LANGS) {
      for (const key of keys) {
        expect(DICTIONARIES[code][key].length, `${code} ${key}`).toBeGreaterThan(5);
        if (code !== "en") expect(DICTIONARIES[code][key], `${code} ${key}`).not.toBe(DICTIONARIES.en[key]);
      }
    }
  });
});

describe("the notice names what the enabled modules read", () => {
  it("always names the battery and the versions, then one item per module that reads more", () => {
    expect(readItems([])).toEqual([t("real.notice.reads.base")]);
    expect(readItems(["live", "sleep"])).toEqual([t("real.notice.reads.base"), t("real.notice.reads.live"), t("real.notice.reads.sleep")]);
  });

  it("skips a module that reads nothing from the device", () => {
    expect(readItems(["integrations"])).toEqual([t("real.notice.reads.base")]);
  });

  it("follows the language and starts every real-device and bar text in lowercase", () => {
    for (const code of LANGS) {
      for (const key of Object.keys(DICTIONARIES[code]).filter((k) => k.startsWith("real.") || k.startsWith("bar."))) {
        const text = DICTIONARIES[code][key as keyof (typeof DICTIONARIES)["en"]];
        expect(text, `${code} ${key}`).toBe(text.replace(/^\p{Lu}/u, (c) => c.toLowerCase()));
      }
    }
    setLang("fr", { persist: false });
    expect(readItems(["live"])[1]).toContain("rythme cardiaque");
  });
});
