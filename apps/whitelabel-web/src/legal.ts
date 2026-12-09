// The footer's legal line links the site's legal page (/legal/), which holds the full disclaimer
// and privacy text in four languages. It is a same-origin path on purpose: the built app names no
// outside origin (scripts/check-origins.mjs). On the hosted copy (/app/) the page sits next to the
// app; a white-label fork hosted elsewhere points these links at its own legal page. The about
// panel keeps the full disclaimer either way.

const LEGAL = "/legal/";
const LANGS = new Set(["en", "pt", "es", "fr"]);

export type LegalPage = "disclaimer" | "privacy";

/** The legal page, opened at `page`, in the UI language `code` (english when the site lacks it). */
export function legalUrl(code: string, page: LegalPage): string {
  const lang = LANGS.has(code) ? code : "en";
  return `${LEGAL}?lang=${lang}#${page}-${lang}`;
}
