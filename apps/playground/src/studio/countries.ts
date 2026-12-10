// The countries of the studio's footer picker. A country sets what the preview shows its users: the
// app's language (one of the four the app ships in), the number and date formats (an Intl locale),
// the distance unit, and which privacy regime applies (a region of apps/shared/privacy/regions.json,
// made from docs/compliance/checklist.yaml). A country the checklist does not cover gets the
// strictest defaults ("unknown"), as the app itself does. Not legal advice.

import regionsJson from "../../../shared/privacy/regions.json";
import type { Lang } from "../lang.ts";

export interface Country {
  id: string;
  /** ISO 3166 region code for Intl.DisplayNames, or null for a subdivision with its own label */
  iso: string | null;
  /** the app text's language: the closest of the four the app ships in */
  lang: Lang;
  /** number and date formats */
  locale: string;
  units: "metric" | "imperial";
  /** a region id of regions.json, or "unknown" for the strictest defaults */
  region: string;
}

export const COUNTRIES: readonly Country[] = [
  { id: "us", iso: "US", lang: "en", locale: "en-US", units: "imperial", region: "us" },
  { id: "us-ca", iso: null, lang: "en", locale: "en-US", units: "imperial", region: "us-ca" },
  { id: "us-wa", iso: null, lang: "en", locale: "en-US", units: "imperial", region: "us-wa" },
  { id: "gb", iso: "GB", lang: "en", locale: "en-GB", units: "imperial", region: "uk" },
  { id: "ca", iso: "CA", lang: "en", locale: "en-CA", units: "metric", region: "ca" },
  { id: "au", iso: "AU", lang: "en", locale: "en-AU", units: "metric", region: "au" },
  { id: "br", iso: "BR", lang: "pt", locale: "pt-BR", units: "metric", region: "br" },
  { id: "pt", iso: "PT", lang: "pt", locale: "pt-PT", units: "metric", region: "eu" },
  { id: "es", iso: "ES", lang: "es", locale: "es-ES", units: "metric", region: "eu" },
  { id: "mx", iso: "MX", lang: "es", locale: "es-MX", units: "metric", region: "unknown" },
  { id: "fr", iso: "FR", lang: "fr", locale: "fr-FR", units: "metric", region: "eu" },
  { id: "de", iso: "DE", lang: "en", locale: "de-DE", units: "metric", region: "eu" },
  { id: "cn", iso: "CN", lang: "en", locale: "zh-CN", units: "metric", region: "cn" },
];

export const COUNTRY_IDS: readonly string[] = COUNTRIES.map((c) => c.id);

export interface Regime {
  id: string;
  name: string;
  page: string;
}

export interface RegionDefaults {
  sharing: string;
  consent: string;
  export: boolean;
  delete: boolean;
  rights_response_days: number | null;
  min_age: number | null;
  notice_languages: string[];
}

export interface Region {
  id: string;
  name: string;
  regimes: Regime[];
  defaults: RegionDefaults;
}

interface RegionsFile {
  last_checked: string;
  strictest: Region;
  regions: Region[];
}

export const REGIONS = regionsJson as unknown as RegionsFile;

/** The privacy region of an id, or the strictest defaults. Only the tests use it since the privacy block was replaced by the legal link; kept as the typed lookup of regions.json. */
export function regionFor(id: string): Region {
  return REGIONS.regions.find((r) => r.id === id) ?? REGIONS.strictest;
}

export function countryFor(id: string): Country | null {
  return COUNTRIES.find((c) => c.id === id) ?? null;
}

/** Where a regime's page lives for a reader: the public code repo (the private repo is never linked). Not used by the studio any more; kept for later links. */
export const COMPLIANCE_BASE = "https://github.com/MOQ1-dev/moq1/blob/main/docs/compliance/";
