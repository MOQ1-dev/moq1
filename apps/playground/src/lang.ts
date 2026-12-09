// Language choice, the same way as the front door (site/site.js): `?lang=` first, then the browser's
// languages, else English. Nothing is stored; the choice lives in `?lang=` only.

export const LANGS = ["en", "pt", "es", "fr"] as const;
export type Lang = (typeof LANGS)[number];

export function isLang(code: string): code is Lang {
  return (LANGS as readonly string[]).includes(code);
}

/** `search` is `location.search`; `languages` is `navigator.languages`. */
export function detectLang(search: string, languages: readonly string[]): Lang {
  const asked = new URLSearchParams(search).get("lang");
  if (asked) {
    const code = asked.slice(0, 2).toLowerCase();
    if (isLang(code)) return code;
  }
  for (const entry of languages) {
    const code = String(entry).slice(0, 2).toLowerCase();
    if (isLang(code)) return code;
  }
  return "en";
}

export function nextLang(lang: Lang): Lang {
  return LANGS[(LANGS.indexOf(lang) + 1) % LANGS.length] as Lang;
}

/** The value for the `lang` attribute of the page. */
export function htmlLang(lang: Lang): string {
  return lang === "pt" ? "pt-BR" : lang;
}
