// What the measurements panel lists, as plain functions (no page, no twin): which measures a device
// shows, which of them the unit's own support flags hide, which go in the collapsed "medical-grade"
// section, and how a settings answer maps to a switch. The panel (../measures.ts) draws the result.

import type { Measure, MeasureSettings } from "@moq1/sdk";
import type { SupportFields } from "./types.ts";

export interface Listing {
  /** The rows with a switch (or the "not in our spec" line): everything that is neither medical nor sensitive. */
  main: readonly Measure[];
  /** Medical and sensitive measures, shown collapsed, without a switch. */
  medical: readonly Measure[];
  /** Measures the unit's support flags say it does not have. */
  hidden: readonly Measure[];
}

/** Does the unit say it has this measure? `supportFlag` is `set_time.<field>` (a bool) or
 *  `set_time.<flags field>.<bit name>`. Without an answer, or without a flag in the spec, it is shown. */
export function isSupported(measure: Measure, fields: SupportFields | null): boolean {
  const flag = measure.supportFlag;
  if (flag === null || fields === null) return true;
  const parts = flag.split(".");
  if (parts[0] !== "set_time") return true;
  if (parts.length === 2) {
    const value = fields[parts[1] as string];
    return value === undefined ? true : value === true;
  }
  const list = fields[parts[1] as string];
  if (!Array.isArray(list)) return true; // the flags field is not in this answer: nothing says it is missing
  return list.includes(parts[2]);
}

/** A measure goes in the collapsed section when it is medical or sensitive. */
export function isGuarded(measure: Measure): boolean {
  return measure.tags.medical || measure.tags.sensitive;
}

/** Split a device's measures into the rows to draw, in catalogue order. */
export function listMeasures(measures: readonly Measure[], fields: SupportFields | null): Listing {
  const main: Measure[] = [];
  const medical: Measure[] = [];
  const hidden: Measure[] = [];
  for (const m of measures) {
    if (!isSupported(m, fields)) hidden.push(m);
    else if (isGuarded(m)) medical.push(m);
    else main.push(m);
  }
  return { main, medical, hidden };
}

/** The disclaimer shows whenever a drawn row is tagged as an estimate. */
export function needsDisclaimer(listing: Pick<Listing, "main" | "medical">): boolean {
  return [...listing.main, ...listing.medical].some((m) => m.tags.estimate);
}

/** The request that reads a measure's setting. */
export function readRequest(): Record<string, unknown> {
  return { action: "read" };
}

/** The request that writes a measure's setting. The interval, when the setting has one, is the chosen
 *  one, else the last one read, else the first choice. */
export function writeRequest(s: MeasureSettings, on: boolean, interval: number | null): Record<string, unknown> {
  const values: Record<string, unknown> = { action: "write", [s.enabledField]: on ? s.onValue : s.offValue };
  if (s.intervalField !== null) values[s.intervalField] = interval ?? s.intervalChoices?.[0] ?? 0;
  return values;
}

/** The state a settings answer reports (null when the answer has no usable enabled field). */
export function readState(s: MeasureSettings, fields: Record<string, unknown>): { on: boolean; interval: number | null } | null {
  const enabled = fields[s.enabledField];
  if (enabled === undefined) return null;
  const raw = s.intervalField === null ? undefined : fields[s.intervalField];
  return { on: enabled === s.onValue, interval: typeof raw === "number" ? raw : null };
}

/** The interval choices to offer: the spec's, plus the unit's own value when it is not one of them. */
export function intervalOptions(s: MeasureSettings, current: number | null): number[] {
  const choices = [...(s.intervalChoices ?? [])];
  if (current !== null && current > 0 && !choices.includes(current)) choices.push(current);
  return choices.sort((a, b) => a - b);
}
