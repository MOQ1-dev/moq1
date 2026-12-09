// Branding: one JSON file, loaded at run time, so changing it needs no rebuild of the code.
// Colours become CSS variables (defaults live in style.css); `features` picks which modules the
// app may show (a module also needs the device to support it); `integrations` configures the
// webhook. The file is checked against brand.schema.json when it loads: a file that is not valid
// is not used, the defaults are, and a banner names the field that is wrong.
//
// The file is public (the browser downloads it): it must never hold secrets or tokens.

import schemaJson from "../brand.schema.json";
import { msg, translate, type Message } from "./i18n";
import { parseRegion, type RegionId } from "./privacy/regions";
import { validateAgainst, type Schema } from "./schema";

export const WEBHOOK_EVENTS = ["workout.finished", "sleep.synced"] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];

export interface WebhookConfig {
  url: string;
  events: WebhookEvent[];
}

export interface Brand {
  name: string;
  tagline: string;
  /** Relative path of the logo image (a remote logo would be a third-party request). */
  logo: string;
  /** Where the users are: picks the privacy notice and defaults. `unknown` is the strictest. */
  region: RegionId;
  /** Link to the privacy policy (relative path or https URL). The user opens it; the app never fetches it. */
  privacyPolicy: string;
  /** CSS colour values by role: primary, accent, background, surface, text, muted, danger, warning. */
  colors: Record<string, string>;
  /** Module ids the brand offers. */
  features: string[];
  workout: {
    /** Maximum heart rate (bpm) the five zones are percentages of. An assumption, not medical
     *  advice: set it per product or per user. */
    maxHr: number;
  };
  live: {
    /** Seconds between keep-alive commands while a live heart-rate measurement runs. The spec
     *  says "periodically" and gives no interval. */
    keepaliveSec: number;
  };
  integrations: {
    webhook?: WebhookConfig;
  };
}

export const DEFAULT_MAX_HR = 190;
export const DEFAULT_KEEPALIVE_SEC = 10;

/** The template policy page that ships with the app. */
export const DEFAULT_PRIVACY_POLICY = "privacy-policy.html";

export const DEFAULT_BRAND: Brand = {
  name: "wellness",
  tagline: "",
  logo: "",
  region: "unknown",
  privacyPolicy: DEFAULT_PRIVACY_POLICY,
  colors: {},
  features: ["live", "workouts", "sleep", "history", "integrations"],
  workout: { maxHr: DEFAULT_MAX_HR },
  live: { keepaliveSec: DEFAULT_KEEPALIVE_SEC },
  integrations: {},
};

export const BRAND_SCHEMA = schemaJson as unknown as Schema;

/** Problems of a brand file against brand.schema.json, as "field: message". Empty means valid. */
export function validateBrand(raw: unknown): string[] {
  return validateAgainst(BRAND_SCHEMA, raw);
}

function bounded(v: unknown, min: number, max: number, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) && v >= min && v <= max ? v : fallback;
}

function text(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}

/** A relative path only: no scheme, no leading slash (so no `//host`), no `..` segment. */
function relativePath(v: unknown, fallback: string): string {
  return typeof v === "string" && /^(?!(.*\/)?\.\.(\/|$))[A-Za-z0-9._][A-Za-z0-9._/-]*$/.test(v) ? v : fallback;
}

/** A relative path or an https URL without credentials. */
function policyLink(v: unknown): string {
  if (typeof v === "string" && /^https:\/\/[^\s/?#@]+(\/\S*)?$/.test(v)) return v;
  return relativePath(v, DEFAULT_PRIVACY_POLICY);
}

function section(v: unknown): Record<string, unknown> {
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>) : {};
}

function webhookOf(v: unknown): WebhookConfig | undefined {
  const o = section(v);
  if (typeof o.url !== "string" || !Array.isArray(o.events)) return undefined;
  const events = WEBHOOK_EVENTS.filter((e) => (o.events as unknown[]).includes(e));
  return events.length > 0 && isAllowedWebhookUrl(o.url) ? { url: o.url, events } : undefined;
}

/** https only, except the local receiver: http://127.0.0.1 or http://localhost on any port. No
 *  credentials in the URL. Matches the pattern in brand.schema.json. */
export function isAllowedWebhookUrl(url: string): boolean {
  return /^(https:\/\/[^\s/?#@]+|http:\/\/(127\.0\.0\.1|localhost)(:[0-9]{1,5})?)(\/\S*)?$/.test(url);
}

/** Read a brand file leniently: wrong or missing parts fall back to defaults. (Whole-file
 *  validation against the schema is `validateBrand`; this fills in what is left.) */
export function parseBrand(raw: unknown): Brand {
  const o = section(raw);
  const colors: Record<string, string> = {};
  if (typeof o.colors === "object" && o.colors !== null) {
    for (const [role, value] of Object.entries(o.colors)) {
      if (typeof value === "string" && /^[a-z][a-z0-9-]*$/i.test(role)) colors[role] = value;
    }
  }
  const features = Array.isArray(o.features)
    ? o.features.filter((f): f is string => typeof f === "string")
    : DEFAULT_BRAND.features;
  const webhook = webhookOf(section(o.integrations).webhook);
  return {
    name: text(o.name, DEFAULT_BRAND.name),
    tagline: text(o.tagline, DEFAULT_BRAND.tagline),
    logo: relativePath(o.logo, DEFAULT_BRAND.logo),
    region: parseRegion(o.region),
    privacyPolicy: policyLink(o.privacyPolicy),
    colors,
    features,
    workout: { maxHr: bounded(section(o.workout).maxHr, 100, 250, DEFAULT_MAX_HR) },
    live: { keepaliveSec: bounded(section(o.live).keepaliveSec, 1, 60, DEFAULT_KEEPALIVE_SEC) },
    integrations: webhook ? { webhook } : {},
  };
}

// --- which brand file to load

export const BRAND_ID_PATTERN = /^[a-z0-9-]+$/;

export interface BrandChoice {
  /** An example brand id from `?brand=`; none means the default `brand.json`. */
  id?: string;
  /** Why the `?brand=` value was ignored, in English. */
  note?: string;
  /** The same, as a message the shell shows in the current language. */
  message?: Message;
}

/** Read `?brand=<id>`. An id must be lower-case letters, digits and dashes; anything else is
 *  ignored with a note (never used to build a path). */
export function brandChoice(search: string): BrandChoice {
  const params = new URLSearchParams(search);
  if (!params.has("brand")) return {};
  const id = params.get("brand") ?? "";
  if (!BRAND_ID_PATTERN.test(id)) {
    const message = msg("brand.badId");
    return { note: translate("en", message.key), message };
  }
  return { id };
}

export interface LoadResult {
  brand: Brand;
  /** What was ignored or wrong, as messages the shell shows in the current language. */
  messages: Message[];
  /** The same messages in English (for logs and tests). */
  notes: string[];
}

function result(brand: Brand, messages: Message[]): LoadResult {
  return { brand, messages, notes: messages.map((m) => translate("en", m.key, m.params)) };
}

type Fetcher = (url: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "status" | "json">>;

/** Load a brand. Never throws: a missing, unreadable or invalid file gives the defaults and a note. */
export async function loadBrand(choice: BrandChoice = {}, fetcher: Fetcher = (u, i) => fetch(u, i)): Promise<LoadResult> {
  const messages: Message[] = choice.message ? [choice.message] : [];
  const id = choice.id;
  const url = id ? `brands/${id}.json` : "brand.json";
  // the label is part of a sentence, so it is built in the language the sentence is shown in
  const label = id ? msg("brand.fileLabel", { id }) : null;
  let raw: unknown;
  try {
    const response = await fetcher(url, { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    raw = await response.json();
  } catch (err) {
    if (id) {
      // not served (or not JSON, as a single-page host answers for unknown paths): not a shipped example
      const fallback = await loadBrand({}, fetcher);
      return result(fallback.brand, [...messages, msg("brand.notShipped", { id }), ...fallback.messages]);
    }
    return result(DEFAULT_BRAND, [...messages, msg("brand.loadFailed", { error: String(err) })]);
  }
  const problems = validateBrand(raw);
  if (problems.length > 0) {
    // the problems are technical ("field: message") and stay as the schema checker words them
    const shown = problems.slice(0, 3).join("; ");
    const more = problems.length > 3 ? msg("brand.more", { count: problems.length - 3 }) : "";
    return result(DEFAULT_BRAND, [...messages, msg("brand.invalid", { label: label ?? "brand.json", problems: shown, more })]);
  }
  const brand = parseBrand(raw);
  if (id && brand.logo) brand.logo = `brands/${id}/${brand.logo}`;
  return result(brand, messages);
}

export function applyBrand(brand: Brand, doc: Document = document): void {
  const root = doc.documentElement;
  for (const [role, value] of Object.entries(brand.colors)) root.style.setProperty(`--color-${role}`, value);
  doc.title = brand.name;
}
