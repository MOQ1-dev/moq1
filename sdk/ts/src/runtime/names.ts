// Hand-written. Friendly names for the stand's real devices. The advertised name of a real unit
// ends in 4 hex digits; the part before them is a maker model code that apps must not show, so an
// app shows `friendlyName(...)` instead. The table is generated from stand/names.json.

import { STAND_NAMES, type StandName } from "../generated/names";

/** The last 4 hex characters of an advertised name, upper case; null when it has none. */
export function standSuffix(advertisedName: string | null | undefined): string | null {
  const m = /[0-9a-fA-F]{4}$/.exec(advertisedName ?? "");
  return m ? m[0].toUpperCase() : null;
}

function generic(category: string | null | undefined): string {
  return `moq1 ${category === "band" || category === "ring" ? category : "device"}`;
}

/** The friendly name of a device of the family (one that matched the spec's advertising rules):
 *  its name in the stand name map, else `moq1 band · XXXX` / `moq1 ring · XXXX` (by category) or
 *  `moq1 device · XXXX` when the category is unknown. Null when the advertised name has no 4-hex
 *  suffix. A slot with an empty suffix matches nothing. */
export function friendlyName(
  advertisedName: string | null | undefined,
  category?: string | null,
  table: readonly StandName[] = STAND_NAMES,
): string | null {
  const suffix = standSuffix(advertisedName);
  if (suffix === null) return null;
  const known = table.find((d) => d.suffix !== "" && d.suffix.toUpperCase() === suffix);
  return known ? known.name : `${generic(category)} · ${suffix}`;
}

const PREFIX = "moq1 ";

/** Any case, trimmed, runs of whitespace collapsed to one space. */
function norm(text: string | null | undefined): string {
  return (text ?? "").trim().split(/\s+/).join(" ").toLowerCase();
}

/** A friendly name as a selector can write it: in full ("moq1 ring 1") or as on the sticker
 *  ("ring 1"). */
function forms(name: string | null | undefined): string[] {
  const full = norm(name);
  if (full === "") return [];
  return full.startsWith(PREFIX) ? [full, full.slice(PREFIX.length)] : [full];
}

/** The category of the listed device a selector names (friendly name in full or without "moq1 ",
 *  or its 4-hex suffix), or null when it names no listed device. Any case, extra spaces ignored. */
export function listedCategory(
  selector: string | null | undefined,
  table: readonly StandName[] = STAND_NAMES,
): "band" | "ring" | null {
  const want = norm(selector);
  if (want === "") return null;
  for (const d of table) {
    if (forms(d.name).includes(want) || (d.suffix !== "" && want === d.suffix.toLowerCase())) return d.category;
  }
  return null;
}

/** Does a selector (what a visitor typed: "moq1 ring 1", "ring 1", the 4-hex suffix or the
 *  advertised name, any case) pick this device of the family? `category` is what its advertisement
 *  said. The same rules as the python `names.selects`. */
export function selectsName(
  selector: string | null | undefined,
  advertisedName: string | null | undefined,
  category?: string | null,
  table: readonly StandName[] = STAND_NAMES,
): boolean {
  const want = norm(selector);
  if (want === "") return false;
  if (norm(advertisedName) === want) return true;
  const suffix = standSuffix(advertisedName);
  if (suffix === null) return false;
  return want === suffix.toLowerCase() || forms(friendlyName(advertisedName, category, table)).includes(want);
}

/** What to show for a device of the family: its friendly name, or the generic name without a
 *  suffix when the advertised name has none. Never the advertised name itself. */
export function displayName(
  advertisedName: string | null | undefined,
  category?: string | null,
  table: readonly StandName[] = STAND_NAMES,
): string {
  return friendlyName(advertisedName, category, table) ?? generic(category);
}
