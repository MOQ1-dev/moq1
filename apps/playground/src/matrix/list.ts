// What the capability list shows, as plain functions (no page, no twin): which group each capability of
// a device falls in and the counts. The panel (../matrix.ts) draws the result.
//
//   verified  the spec says it was checked on a real device (confidence verified)
//   to-check  in the spec, with a confidence below verified
//   absent    in the catalogue, but this device does not have it

import type { Capability, CapabilityId, Confidence, Measure, MeasureKey } from "@moq1/sdk";

export type Status = "verified" | "to-check" | "absent";

export const STATUSES: readonly Status[] = ["verified", "to-check", "absent"];

export interface CapabilityRow {
  id: CapabilityId;
  status: Status;
  /** The spec confidence of a capability the device has (shown as is for "to-check"); null when absent. */
  confidence: Confidence | null;
  /** The measure this capability is about, when it is one. */
  measure: MeasureKey | null;
  estimate: boolean;
  medical: boolean;
  sensitive: boolean;
}

export interface Grouped {
  verified: readonly CapabilityRow[];
  toCheck: readonly CapabilityRow[];
  absent: readonly CapabilityRow[];
}

export interface Counts {
  verified: number;
  toCheck: number;
  absent: number;
}

/** Which measure a capability reports on. A capability not listed here is not a measure (clock, battery...). */
export const MEASURE_OF: Partial<Record<CapabilityId, MeasureKey>> = {
  live_heart_rate: "heart_rate",
  heart_rate_history: "heart_rate",
  live_spo2: "spo2",
  spo2_history: "spo2",
  spo2_settings: "spo2",
  live_hrv: "hrv",
  hrv_history: "hrv",
  hrv_settings: "hrv",
  live_stress: "stress",
  stress_history: "stress",
  stress_settings: "stress",
  temperature: "temperature",
  live_temperature: "temperature",
  menstruation_settings: "menstruation",
  live_activity: "steps",
  steps_history: "steps",
  sleep_history: "sleep",
};

/** The status of one capability entry of one device. */
export function statusOf(cap: Capability | undefined): Status {
  if (!cap || !cap.available) return "absent";
  return cap.confidence === "verified" ? "verified" : "to-check";
}

/** Every capability id of the catalogue for one device, in catalogue order, with its status and tags. */
export function listCapabilities(
  ids: readonly CapabilityId[],
  caps: Readonly<Partial<Record<CapabilityId, Capability>>>,
  measures: readonly Measure[],
): CapabilityRow[] {
  return ids.map((id) => {
    const cap = caps[id];
    const status = statusOf(cap);
    const measure = MEASURE_OF[id] ?? null;
    const tags = measure === null ? undefined : measures.find((m) => m.key === measure)?.tags;
    return {
      id,
      status,
      confidence: status === "absent" || !cap ? null : cap.confidence,
      measure,
      estimate: tags?.estimate ?? false,
      medical: tags?.medical ?? false,
      sensitive: tags?.sensitive ?? false,
    };
  });
}

export function groupRows(rows: readonly CapabilityRow[]): Grouped {
  return {
    verified: rows.filter((r) => r.status === "verified"),
    toCheck: rows.filter((r) => r.status === "to-check"),
    absent: rows.filter((r) => r.status === "absent"),
  };
}

export function countRows(rows: readonly CapabilityRow[]): Counts {
  const g = groupRows(rows);
  return { verified: g.verified.length, toCheck: g.toCheck.length, absent: g.absent.length };
}

/** The disclaimer shows whenever a row of a device the unit has is tagged as an estimate. */
export function needsDisclaimer(rows: readonly CapabilityRow[]): boolean {
  return rows.some((r) => r.status !== "absent" && r.estimate);
}

/** The public spec page of a device. */
export function specUrl(category: string, deviceId: string): string {
  return `https://github.com/MOQ1-dev/moq1/blob/main/devices/${category}/${deviceId}/protocol.md`;
}
