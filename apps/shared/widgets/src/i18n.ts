import en from "../strings/en.json";
import es from "../strings/es.json";
import fr from "../strings/fr.json";
import ptBR from "../strings/pt-BR.json";
import type { Lang, WidgetId } from "./types.ts";

export const LANGS: readonly Lang[] = ["en", "pt-BR", "es", "fr"];

const TABLES: Record<Lang, Record<string, string>> = {
  en,
  "pt-BR": ptBR,
  es,
  fr,
};

/** The text shown when a key is missing in a language and in english. A test looks for it. */
export const MISSING_MARK = "[missing:";

export function isLang(value: unknown): value is Lang {
  return typeof value === "string" && (LANGS as readonly string[]).includes(value);
}

export function t(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const raw = TABLES[lang][key] ?? TABLES.en[key];
  if (raw === undefined) return `${MISSING_MARK}${key}]`;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

export function widgetTitle(id: WidgetId, lang: Lang): string {
  return t(lang, `${id}.title`);
}

/** Plural form key suffix for a count: "one" or "other" (the strings carry just these two). */
export function plural(lang: Lang, n: number): "one" | "other" {
  return new Intl.PluralRules(lang).select(n) === "one" ? "one" : "other";
}

export function numberFormat(lang: Lang, opts?: Intl.NumberFormatOptions): Intl.NumberFormat {
  return new Intl.NumberFormat(lang, opts);
}

/** House style is lowercase, also for dates ("dec 10" rather than "Dec 10"). */
function lower(lang: Lang, text: string): string {
  return text.toLocaleLowerCase(lang);
}

const DAY_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A date with its time, in the reader's time zone. */
export function formatDateTime(lang: Lang, iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return lower(lang, new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(d));
}

/** Just the time of day. */
export function formatTime(lang: Lang, iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return lower(lang, new Intl.DateTimeFormat(lang, { timeStyle: "short" }).format(d));
}

/** A calendar day. A bare "2026-12-09" is a day, not an instant, so no time zone shifts it. */
export function formatDay(lang: Lang, iso: string): string {
  const m = DAY_ONLY.exec(iso);
  if (m) {
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    return lower(lang, new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "UTC" }).format(d));
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return lower(lang, new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(d));
}

/** Short weekday name of the day `back` days before `today` (a bare day or an instant). */
export function weekdayBack(lang: Lang, today: string | undefined, back: number): string {
  let y: number;
  let mo: number;
  let da: number;
  const m = today ? DAY_ONLY.exec(today) : null;
  if (m) {
    [y, mo, da] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else {
    const now = today ? new Date(today) : new Date();
    const base = Number.isNaN(now.getTime()) ? new Date() : now;
    [y, mo, da] = [base.getFullYear(), base.getMonth() + 1, base.getDate()];
  }
  const d = new Date(Date.UTC(y, mo - 1, da - back));
  return lower(lang, new Intl.DateTimeFormat(lang, { weekday: "short", timeZone: "UTC" }).format(d));
}

/** Minutes as "7 h 30 min" (the hours part is left out under one hour). */
export function formatDuration(lang: Lang, minutes: number): string {
  const nf = numberFormat(lang, { maximumFractionDigits: 0 });
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  const min = `${nf.format(m)} ${t(lang, "unit.min")}`;
  return h > 0 ? `${nf.format(h)} ${t(lang, "unit.h")} ${min}` : min;
}

/** Seconds as "00:12:34". */
export function formatClock(lang: Lang, seconds: number): string {
  const two = numberFormat(lang, { minimumIntegerDigits: 2, useGrouping: false });
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${two.format(h)}:${two.format(m)}:${two.format(s)}`;
}
