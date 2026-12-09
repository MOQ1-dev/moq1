// The privacy notice text for a region: one translated sentence about the law and the user's
// rights (privacy.region.<id>.notice), then lines built from the region's defaults, then what is
// always true of this app. Plain wording, a summary and not legal advice.

import { LANGS, LOCALE, lang, t, type Key } from "../i18n";
import { regionFor, type RegionId } from "./regions";

const NAME_KEY: Record<RegionId, Key> = {
  eu: "privacy.region.eu.name",
  uk: "privacy.region.uk.name",
  br: "privacy.region.br.name",
  cn: "privacy.region.cn.name",
  ca: "privacy.region.ca.name",
  au: "privacy.region.au.name",
  us: "privacy.region.us.name",
  "us-wa": "privacy.region.us-wa.name",
  "us-ca": "privacy.region.us-ca.name",
  "us-other": "privacy.region.us-other.name",
  unknown: "privacy.region.unknown.name",
};

const NOTICE_KEY: Record<RegionId, Key> = {
  eu: "privacy.region.eu.notice",
  uk: "privacy.region.uk.notice",
  br: "privacy.region.br.notice",
  cn: "privacy.region.cn.notice",
  ca: "privacy.region.ca.notice",
  au: "privacy.region.au.notice",
  us: "privacy.region.us.notice",
  "us-wa": "privacy.region.us-wa.notice",
  "us-ca": "privacy.region.us-ca.notice",
  "us-other": "privacy.region.us-other.notice",
  unknown: "privacy.region.unknown.notice",
};

/** The region's name in the current language. */
export function regionName(id: RegionId): string {
  return t(NAME_KEY[id]);
}

/** Does the app ship a translation for this BCP 47 code (pt-BR counts as pt)? */
function shipsLanguage(code: string): boolean {
  const prefix = code.slice(0, 2).toLowerCase();
  return (LANGS as readonly string[]).includes(prefix);
}

/** A language's name in the current language, lower case; the code itself when the browser cannot name it. */
function languageName(code: string): string {
  try {
    const locale = LOCALE[lang()];
    return new Intl.DisplayNames([locale], { type: "language" }).of(code)?.toLocaleLowerCase(locale) ?? code;
  } catch {
    return code;
  }
}

/** The notice for a region, one paragraph per entry, in the current language. */
export function noticeLines(id: RegionId): string[] {
  const { defaults } = regionFor(id);
  const lines = [t(NOTICE_KEY[id])];
  if (defaults.rights_response_days !== null) lines.push(t("privacy.notice.days", { days: defaults.rights_response_days }));
  if (defaults.min_age !== null) lines.push(t("privacy.notice.age", { age: defaults.min_age }));
  for (const code of defaults.notice_languages) {
    if (!shipsLanguage(code)) lines.push(t("privacy.notice.language", { language: languageName(code) }));
  }
  lines.push(t("privacy.notice.local"), t("privacy.notice.rights"), t("privacy.notice.moq1"), t("privacy.notice.legal"));
  return lines;
}
