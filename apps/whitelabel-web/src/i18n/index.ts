// A tiny i18n layer, no library. The texts live in platform-neutral JSON files in
// apps/shared/strings/ (one per language, shared with the future android and ios apps). English
// (en.json) is the source of truth; the tests check that every other file has exactly its keys.
// Every file in that folder is found by the glob below, so a new language needs no code change.
//
// Language codes and detection are the same as the front door (site/site.js): `en`, `pt`, `es`,
// `fr`; `?lang=` in the URL first, then the brand's own language (if its brand.json sets one),
// then `navigator.languages` (first two letters), else English.
// The choice is remembered by writing `?lang=` into the URL (history.replaceState): no cookie and
// no local storage.

import enJson from "../../../shared/strings/en.json";

/** What a strings file says about its language (the `_meta` object). */
export interface LangMeta {
  /** Two-letter code used by `?lang=` and the front door. */
  code: string;
  /** What the switcher shows. */
  label: string;
  /** The locale for Intl and for the `lang` attribute of the page. */
  locale: string;
  /** Position in the switcher (English first). */
  order: number;
}

/** Every English key, a compile-time union: t("typo") does not compile. */
export type Key = Exclude<keyof typeof enJson, "_meta">;
export type Messages = { readonly [K in Key]: string };

export type Lang = string;

type StringsFile = { _meta: LangMeta } & Partial<Messages>;

const modules = import.meta.glob<StringsFile>("../../../shared/strings/*.json", { eager: true, import: "default" });

const { _meta: _englishMeta, ...english } = enJson;

const files = Object.values(modules)
  .filter((file) => file._meta && typeof file._meta.code === "string")
  .sort((a, b) => a._meta.order - b._meta.order);

export const LANGS: readonly Lang[] = files.map((file) => file._meta.code);

/** What the switcher shows. */
export const LANG_LABEL: Record<Lang, string> = Object.fromEntries(files.map((file) => [file._meta.code, file._meta.label]));

/** The locale for Intl and for the `lang` attribute of the page. */
export const LOCALE: Record<Lang, string> = Object.fromEntries(files.map((file) => [file._meta.code, file._meta.locale]));

/** Each language over English: a key missing from a file shows the English text. */
export const DICTIONARIES: Record<Lang, Messages> = Object.fromEntries(
  files.map((file) => {
    const { _meta, ...texts } = file;
    return [_meta.code, { ...english, ...texts } as Messages];
  }),
);

/** A parameter is a string, a number, or another message (translated in the same language). */
export type Param = string | number | Message;
export type Params = Record<string, Param>;

/** A text to show later, in whatever language is current then (stored in state, not as a string). */
export interface Message {
  key: Key;
  params?: Params;
}

export function msg(key: Key, params?: Params): Message {
  return params ? { key, params } : { key };
}

export function isLang(value: unknown): value is Lang {
  return typeof value === "string" && LANGS.includes(value);
}

/** `?lang=xx` first, then the brand's language (when it sets a known one), then the browser's
 *  languages in order, else English. */
export function detectLang(
  search: string = typeof location === "undefined" ? "" : location.search,
  languages: readonly string[] = typeof navigator === "undefined" ? [] : navigator.languages?.length ? navigator.languages : [navigator.language || "en"],
  brandLang?: string,
): Lang {
  const m = /[?&]lang=([a-z]{2})/i.exec(search);
  const asked = m?.[1]?.toLowerCase();
  if (isLang(asked)) return asked;
  if (isLang(brandLang)) return brandLang;
  for (const entry of languages) {
    const prefix = String(entry).slice(0, 2).toLowerCase();
    if (isLang(prefix)) return prefix;
  }
  return "en";
}

// --- translating

export function translate(lang: Lang, key: Key, params?: Params): string {
  const template = DICTIONARIES[lang][key];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (!Object.hasOwn(params, name)) return whole;
    const value = params[name] as Param;
    return typeof value === "object" ? translate(lang, value.key, value.params) : String(value);
  });
}

let current: Lang = "en";
const listeners = new Set<(lang: Lang) => void>();

export function lang(): Lang {
  return current;
}

/** The text for `key` in the current language, with `{name}` placeholders filled from `params`. */
export function t(key: Key, params?: Params): string {
  return translate(current, key, params);
}

export function tm(message: Message): string {
  return t(message.key, message.params);
}

/** Keys that come in `<base>.one` and `<base>.other` forms. */
export type PluralBase = Key extends infer K ? (K extends `${infer B}.one` ? B : never) : never;

/** A counted text: "1 night", "2 nights". `{count}` is filled in. */
export function tn(base: PluralBase, count: number, params: Params = {}): string {
  return t(`${base}.${count === 1 ? "one" : "other"}` as Key, { ...params, count: fmtNumber(count) });
}

export function onLangChange(callback: (lang: Lang) => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export interface SetLangOptions {
  /** Write `?lang=` into the address bar (default). Detection at start-up does not. */
  persist?: boolean;
}

/** Switch the language in place: sets the page's `lang`, optionally the URL, and tells listeners. */
export function setLang(next: Lang, options: SetLangOptions = {}): void {
  const changed = next !== current;
  current = next;
  if (typeof document !== "undefined") document.documentElement.lang = LOCALE[next];
  if (changed && options.persist !== false && typeof history !== "undefined" && typeof location !== "undefined") {
    const url = new URL(location.href);
    url.searchParams.set("lang", next);
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }
  if (changed) for (const listener of [...listeners]) listener(next);
}

/** The language after `from` in switcher order (en, pt, es, fr, then any added ones). */
export function nextLang(from: Lang = current): Lang {
  return LANGS[(LANGS.indexOf(from) + 1) % LANGS.length] as Lang;
}

/** An embedding page can switch the language in place:
 *  `iframe.contentWindow.postMessage({ type: "moq1:lang", lang: "fr" }, location.origin)`.
 *  Only messages from the same origin are accepted. Returns a function that removes the hook. */
export function installLangMessageHook(
  target: Pick<Window, "addEventListener" | "removeEventListener"> & { location: { origin: string } } = window,
): () => void {
  const handler = (event: Event): void => {
    const e = event as MessageEvent;
    if (e.origin !== target.location.origin) return;
    const data = e.data as { type?: unknown; lang?: unknown } | null;
    if (typeof data !== "object" || data === null || data.type !== "moq1:lang" || !isLang(data.lang)) return;
    setLang(data.lang);
  };
  target.addEventListener("message", handler);
  return () => target.removeEventListener("message", handler);
}

// --- numbers, dates and lists in the current locale

export function fmtNumber(n: number): string {
  return new Intl.NumberFormat(LOCALE[current]).format(n);
}

export function fmtDateTime(ms: number): string {
  return new Date(ms).toLocaleString(LOCALE[current], { dateStyle: "medium", timeStyle: "short" });
}

export function fmtDate(ms: number): string {
  return new Date(ms).toLocaleDateString(LOCALE[current], { weekday: "short", year: "numeric", month: "short", day: "numeric" });
}

export function fmtTime(ms: number): string {
  return new Date(ms).toLocaleTimeString(LOCALE[current], { hour12: false });
}

export function fmtList(items: readonly string[]): string {
  return new Intl.ListFormat(LOCALE[current], { style: "long", type: "conjunction" }).format(items);
}
