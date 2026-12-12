// The UI in four languages (the shared JSON files): detection follows the
// front door's rule, and the places that build UI text really go through the dictionary.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CAPABILITY_IDS, type CapabilityId } from "@moq1/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { computeBanners } from "../src/banners";
import { loadBrand, brandChoice } from "../src/brand";
import { confidenceNote, formatMinutes } from "../src/format";
import {
  DICTIONARIES,
  LANGS,
  LANG_LABEL,
  LOCALE,
  detectLang,
  fmtList,
  fmtNumber,
  installLangMessageHook,
  lang,
  msg,
  nextLang,
  onLangChange,
  setLang,
  t,
  tn,
  translate,
  type Key,
  type Lang,
} from "../src/i18n";
import { ALL_MODULES, gateModules } from "../src/modules";
import { lastDeliveryText } from "../src/modules/integrations";
import { AppError, errorParam } from "../src/errors";
import { RequestTimeout } from "../src/session";
import { TransportError } from "../src/transport/types";
import { NO_ANSWER_PATTERN, noAnswerText } from "../src/webhook";
import { zoneName, zoneRange } from "../src/workout";
import type { CapabilityView } from "../src/device";

afterEach(() => setLang("en", { persist: false }));

const en = DICTIONARIES.en;
const KEYS = Object.keys(en) as Key[];
const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string).sort();

describe("dictionaries", () => {
  it("offers en, pt, es and fr, with the labels the front door uses", () => {
    expect([...LANGS]).toEqual(["en", "pt", "es", "fr"]);
    expect(LANGS.map((l) => LANG_LABEL[l])).toEqual(["EN", "PT-BR", "ES", "FR"]);
    expect(LOCALE.pt).toBe("pt-BR");
  });

  for (const code of LANGS) {
    describe(code, () => {
      const dict = DICTIONARIES[code];

      it("has exactly the English keys", () => {
        expect(Object.keys(dict).sort()).toEqual([...KEYS].sort());
      });

      it("has a non-empty string for every key", () => {
        for (const key of KEYS) {
          expect(typeof dict[key], key).toBe("string");
          expect(dict[key].trim().length, key).toBeGreaterThan(0);
        }
      });

      it("uses the same {placeholders} as English", () => {
        for (const key of KEYS) expect(placeholders(dict[key]), `${code}: ${key}`).toEqual(placeholders(en[key]));
      });

      it("says that English wins, in its own language", () => {
        expect(dict["footer.translation"].length).toBeGreaterThan(10);
        if (code !== "en") expect(dict["footer.translation"]).not.toBe(en["footer.translation"]);
      });
    });
  }

  it("French uses typographic apostrophes", () => {
    for (const key of KEYS) expect(DICTIONARIES.fr[key], key).not.toContain("'");
  });

  it("every plural base has both a .one and an .other form", () => {
    const bases = KEYS.filter((k) => k.endsWith(".one")).map((k) => k.slice(0, -4));
    expect(bases.length).toBeGreaterThan(0);
    for (const base of bases) expect(KEYS, base).toContain(`${base}.other`);
  });

  it("keeps technical data out of the translations: no confidence tag is translated away", () => {
    // the tags appear in the UI as data; the sentences around them may change, the tags may not
    for (const code of LANGS) {
      const note = DICTIONARIES[code]["about.capYes"];
      expect(note).toContain("{confidence}");
    }
  });
});

describe("detection", () => {
  it("?lang= wins over the browser's languages", () => {
    expect(detectLang("?lang=fr", ["pt-BR", "en"])).toBe("fr");
    expect(detectLang("?brand=x&lang=ES", ["en"])).toBe("es");
    expect(detectLang("?lang=pt-BR", ["en"])).toBe("pt");
  });

  it("falls back to navigator.languages, first two letters, in order", () => {
    expect(detectLang("", ["pt-BR", "en-US"])).toBe("pt");
    expect(detectLang("", ["de-DE", "fr-CA", "en"])).toBe("fr");
    expect(detectLang("", ["ES"])).toBe("es");
  });

  it("the brand's language comes after ?lang= and before the browser's", () => {
    expect(detectLang("", ["en-US"], "pt")).toBe("pt");
    expect(detectLang("?lang=fr", ["en-US"], "pt")).toBe("fr");
    expect(detectLang("?lang=zz", ["en"], "es")).toBe("es");
  });

  it("a brand language that is missing or unknown changes nothing", () => {
    expect(detectLang("", ["fr-CA"], undefined)).toBe("fr");
    expect(detectLang("", ["fr-CA"], "zz")).toBe("fr");
    expect(detectLang("", [], "zz")).toBe("en");
  });

  it("ignores a ?lang= it does not have and ends at English", () => {
    expect(detectLang("?lang=zz", ["it", "de"])).toBe("en");
    expect(detectLang("", [])).toBe("en");
    expect(detectLang("?lang=zz", ["pt"])).toBe("pt");
  });
});

describe("t()", () => {
  it("fills {name} placeholders and leaves unknown ones visible", () => {
    expect(translate("en", "bar.battery", { level: 12 })).toBe("battery 12%");
    expect(translate("fr", "bar.battery", { level: 12 })).toBe("batterie 12 %");
    expect(translate("en", "bar.firmware")).toBe("firmware {version}");
    expect(translate("en", "bar.firmware", { other: 1 })).toBe("firmware {version}");
  });

  it("fills a placeholder from another message in the same language", () => {
    const label = msg("brand.fileLabel", { id: "x" });
    expect(translate("en", "brand.invalid", { label, problems: "a: b", more: "" })).toBe('brand.json: the brand file "x" is not valid, using defaults. fix: a: b.');
    expect(translate("fr", "brand.invalid", { label, problems: "a: b", more: "" })).toContain("« x »");
  });

  it("follows the current language and tells listeners once per change", () => {
    const seen: Lang[] = [];
    const off = onLangChange((l) => seen.push(l));
    expect(lang()).toBe("en");
    expect(t("bar.simulated")).toBe("simulated");
    setLang("pt", { persist: false });
    expect(t("bar.simulated")).toBe("simulada");
    setLang("pt", { persist: false });
    setLang("es", { persist: false });
    expect(t("bar.connectReal")).toBe("conectar dispositivo real");
    off();
    setLang("fr", { persist: false });
    expect(seen).toEqual(["pt", "es"]);
  });

  it("cycles en, pt, es, fr, en", () => {
    expect(nextLang("en")).toBe("pt");
    expect(nextLang("pt")).toBe("es");
    expect(nextLang("es")).toBe("fr");
    expect(nextLang("fr")).toBe("en");
  });

  it("counts with the right form", () => {
    expect(tn("count.night", 1)).toBe("1 night");
    expect(tn("count.night", 2)).toBe("2 nights");
    setLang("fr", { persist: false });
    expect(tn("count.workout", 1)).toBe("1 séance");
    expect(tn("count.workout", 3)).toBe("3 séances");
  });

  it("formats numbers and lists in the current locale", () => {
    expect(fmtNumber(12345.6)).toBe("12,345.6");
    setLang("pt", { persist: false });
    expect(fmtNumber(12345.6)).toBe("12.345,6");
    expect(fmtList(["a", "b"])).toBe("a e b");
    setLang("fr", { persist: false });
    expect(fmtList(["a", "b"])).toBe("a et b");
  });
});

describe("the same-origin message hook", () => {
  function fakeWindow(origin: string) {
    let handler: ((e: Event) => void) | undefined;
    return {
      location: { origin },
      addEventListener: (_: string, h: (e: Event) => void) => {
        handler = h;
      },
      removeEventListener: () => {
        handler = undefined;
      },
      post: (origin: string, data: unknown) => handler?.({ origin, data } as unknown as Event),
      installed: () => handler !== undefined,
    };
  }

  it("switches the language for a valid message from the same origin", () => {
    const w = fakeWindow("https://app.example");
    installLangMessageHook(w as never);
    w.post("https://app.example", { type: "moq1:lang", lang: "es" });
    expect(lang()).toBe("es");
  });

  it("ignores other origins, other types and unknown languages", () => {
    const w = fakeWindow("https://app.example");
    installLangMessageHook(w as never);
    w.post("https://evil.example", { type: "moq1:lang", lang: "fr" });
    w.post("https://app.example", { type: "other", lang: "fr" });
    w.post("https://app.example", { type: "moq1:lang", lang: "de" });
    w.post("https://app.example", "moq1:lang");
    w.post("https://app.example", null);
    expect(lang()).toBe("en");
  });

  it("can be removed", () => {
    const w = fakeWindow("https://app.example");
    const remove = installLangMessageHook(w as never);
    expect(w.installed()).toBe(true);
    remove();
    expect(w.installed()).toBe(false);
  });
});

describe("UI text goes through the dictionary", () => {
  it("banners are translated, and keep their data (numbers, confidence tags) as they are", () => {
    setLang("fr", { persist: false });
    const [low] = computeBanners({ conditions: { lowBattery: true, notWorn: false, battery: { level: 12, charging: true } } });
    expect(low?.text).toBe("batterie faible (12 %). en charge.");
    const [lost] = computeBanners({ transport: { status: "reconnecting", attempt: 3 } });
    expect(lost?.text).toContain("tentative 3");
    const [unsupported] = computeBanners({ unsupported: true });
    expect(unsupported?.text).toBe(DICTIONARIES.fr["banner.unsupported"]);
    const [failed] = computeBanners({ transport: { status: "failed", attempt: 0, failure: "unreachable" } });
    expect(failed?.text).toBe(DICTIONARIES.fr["banner.unreachable"]);
    expect(failed?.retry).toBe(true);
  });

  it("every banner text differs between English and the other languages", () => {
    const inputs = [
      { unsupported: true },
      { transport: { status: "failed" as const, attempt: 0, failure: "denied" as const } },
      { transport: { status: "failed" as const, attempt: 0, failure: "cancelled" as const } },
      { transport: { status: "failed" as const, attempt: 0, failure: "gatt" as const } },
      { transport: { status: "disconnected" as const, attempt: 0 } },
      { conditions: { lowBattery: true, notWorn: true, battery: { level: 9, charging: false } } },
    ];
    for (const input of inputs) {
      const english = computeBanners(input).map((b) => b.text);
      for (const code of ["pt", "es", "fr"] as const) {
        setLang(code, { persist: false });
        const other = computeBanners(input).map((b) => b.text);
        expect(other, code).toHaveLength(english.length);
        other.forEach((text, i) => expect(text, `${code} #${i}`).not.toBe(english[i]));
      }
      setLang("en", { persist: false });
    }
  });

  it("brand-file notes keep a message to translate later", async () => {
    setLang("es", { persist: false });
    const choice = brandChoice("?brand=../x");
    const down = async () => {
      throw new Error("Failed to fetch");
    };
    const loaded = await loadBrand(choice, down);
    expect(loaded.messages.map((m) => m.key)).toEqual(["brand.badId", "brand.loadFailed"]);
    expect(loaded.notes[0]).toMatch(/^brand\.json: the \?brand= value/); // English, for logs
    setLang("fr", { persist: false });
    expect(computeBanners({ notes: loaded.messages })[0]?.text).toContain("n’est pas un identifiant de marque");
  });

  it("formats, confidence notes and delivery lines follow the language", () => {
    setLang("pt", { persist: false });
    expect(formatMinutes(95)).toBe("1 h 35 min");
    const cap = { available: true, confidence: "community" } as unknown as CapabilityView;
    expect(confidenceNote([[t("confidence.heartRate"), cap]])).toBe(
      "confiança da especificação: frequência cardíaca community. só alguns campos foram verificados em hardware real até agora.",
    );
    expect(lastDeliveryText(null)).toBe("nenhum envio ainda.");
    expect(lastDeliveryText({ at: 0, ok: false, event: "workout.finished", status: 500 })).toContain("workout.finished");
    expect(lastDeliveryText({ at: 0, ok: false, event: "workout.finished", error: "no answer within 10 s" })).toContain("sem resposta em 10 s");
    expect(lastDeliveryText({ at: 0, ok: false, event: "workout.finished", error: "Failed to fetch" })).toContain("Failed to fetch");
  });

  it("errors the app words itself carry a message and are shown in the current language", () => {
    const closed = new AppError("err.sessionClosed");
    expect(closed.message).toBe("session closed"); // English stays the message, for logs
    const timeout = new RequestTimeout("battery", 4000);
    expect(timeout.message).toBe("no answer to battery within 4000 ms");
    const refused = new TransportError("gatt", msg("err.bandNotConnected"));
    expect(refused.message).toBe("the band is not connected");
    const browser = new TransportError("gatt", "GATT operation failed");
    setLang("fr", { persist: false });
    expect(translate("fr", "workout.warnStartFailed", { message: errorParam(timeout) })).toBe(
      "impossible de démarrer la mesure de la fréquence cardiaque : pas de réponse à battery en 4000 ms",
    );
    expect(t("note.sessionFailed", { message: errorParam(refused) })).toBe("impossible de démarrer la session : le bracelet n’est pas connecté");
    // text from the browser or the schema checker has no key and is shown as it came
    expect(t("note.sessionFailed", { message: errorParam(browser) })).toContain("GATT operation failed");
    expect(errorParam(new Error("plain"))).toBe("plain");
  });

  it("the webhook timeout text is recognised by the pattern webhook.ts exports", () => {
    expect(NO_ANSWER_PATTERN.exec(noAnswerText(10))?.[1]).toBe("10");
    expect(NO_ANSWER_PATTERN.test("HTTP 500")).toBe(false);
  });

  it("module titles, hidden-module reasons and zone names follow the language", () => {
    const caps = {} as Record<CapabilityId, CapabilityView>;
    for (const id of CAPABILITY_IDS) caps[id] = { available: id !== "sleep_history", confidence: "community", commands: [], notifications: [], reason: "x" };
    setLang("fr", { persist: false });
    expect(ALL_MODULES.map((m) => m.title)).toEqual(["aujourd’hui", "en direct", "séances", "sommeil", "historique", "intégrations"]);
    const { hidden } = gateModules(ALL_MODULES, ["live", "sleep"], caps);
    expect(hidden.find((h) => h.id === "workouts")?.reason).toBe("ne fait pas partie des fonctions de cette marque");
    expect(hidden.find((h) => h.id === "sleep")?.reason).toBe("absent de cet appareil (sleep_history: x)");
    expect(zoneName(3)).toBe("zone 3");
    expect(zoneRange(0, 200)).toBe("sous 100");
    setLang("es", { persist: false });
    expect(zoneName(0)).toBe("por debajo de la zona 1");
  });
});

// --- source scan: nothing in the UI code is a hard-coded sentence

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "src");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

const sources = files(SRC)
  .filter((f) => f.endsWith(".ts") && !f.includes(`${path.sep}i18n${path.sep}`))
  .map((file) => ({ file: path.relative(SRC, file), text: readFileSync(file, "utf8") }));

describe("source scan", () => {
  const ui = sources.filter((s) => s.file === "app.ts" || s.file.startsWith("modules" + path.sep));

  it("no element is built with a literal English text child", () => {
    // h("tag", { attrs }, "Text ...")  or  h("tag", {}, `Text ...`)
    const literalChild = /\bh\(\s*"[a-z0-9]+"\s*,\s*(?:\{\}|\{[^{}]*\})\s*,\s*[`"][A-Za-z]/;
    expect(ui.filter((s) => literalChild.test(s.text)).map((s) => s.file)).toEqual([]);
  });

  it("no text or aria-label is assigned a literal sentence", () => {
    const assigned = /(?:textContent\s*=\s*[`"][A-Za-z]|"aria-label":\s*"[A-Za-z]|title:\s*"[A-Za-z])/;
    expect(ui.filter((s) => assigned.test(s.text)).map((s) => s.file)).toEqual([]);
  });

  it("every key in the dictionary is used somewhere in src (no stale texts)", () => {
    // (a key that does not exist does not compile: t() takes the English key type)
    const all = sources.map((s) => s.text).join("\n");
    const unused = KEYS.filter((k) => !all.includes(`"${k.replace(/\.(one|other)$/, "")}"`) && !all.includes(`"${k}"`));
    expect(unused).toEqual([]);
  });
});
