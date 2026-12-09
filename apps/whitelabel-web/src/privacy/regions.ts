// The privacy regions: which law the notice names and which defaults it states. The data is
// apps/shared/privacy/regions.json (made from docs/compliance/checklist.yaml, shared with the other
// apps); this file only reads it. A region the file does not know, or none at all, gives the
// strictest defaults. Not legal advice.

import regionsJson from "../../../shared/privacy/regions.json";

/** The ids the brand file and the region select accept. `unknown` is the strictest defaults. A test
 *  keeps this list, brand.schema.json and regions.json in step. */
export const REGION_IDS = ["eu", "uk", "br", "cn", "ca", "au", "us", "us-wa", "us-ca", "us-other", "unknown"] as const;
export type RegionId = (typeof REGION_IDS)[number];

export interface RegionDefaults {
  sharing: string;
  consent: string;
  export: boolean;
  delete: boolean;
  /** Days the company has to answer a request about the user's data, when the law sets one. */
  rights_response_days: number | null;
  /** Minimum age (or the age under which a parent's consent is needed), when the law sets one. */
  min_age: number | null;
  /** Languages the notice must also be available in (BCP 47 codes). */
  notice_languages: string[];
}

export interface RegionEntry {
  id: string;
  name: string;
  regimes: { id: string; name: string; page: string }[];
  defaults: RegionDefaults;
}

interface RegionsFile {
  schema: string;
  checklist_version: number;
  last_checked: string;
  disclaimer: string;
  strictest: RegionEntry;
  regions: RegionEntry[];
}

export const REGIONS = regionsJson as unknown as RegionsFile;

export function isRegionId(v: unknown): v is RegionId {
  return typeof v === "string" && (REGION_IDS as readonly string[]).includes(v);
}

/** A region id from a brand file or a stored record; anything else is `unknown`. */
export function parseRegion(v: unknown): RegionId {
  return isRegionId(v) ? v : "unknown";
}

/** The entry for a region, or the strictest defaults when the id is missing or not known. */
export function regionFor(id: string | null | undefined): RegionEntry {
  return REGIONS.regions.find((r) => r.id === id) ?? REGIONS.strictest;
}
