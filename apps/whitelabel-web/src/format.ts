// Text formatting shared by the modules. Words come from the i18n layer; dates and numbers use the
// current locale.

import type { CapabilityView } from "./device";
import { fmtDate, fmtDateTime, t } from "./i18n";

export { fmtDate as formatDate, fmtDateTime as formatDateTime };

/** 3725000 ms -> "1:02:05"; 65000 ms -> "1:05". */
export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/** Minutes after midnight -> "23:00" (wraps past a day). */
export function clockOf(minutes: number): string {
  const wrapped = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}

/** 95 minutes -> "1 h 35 min". */
export function formatMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  return m >= 60 ? t("fmt.hoursMinutes", { hours: Math.floor(m / 60), minutes: m % 60 }) : t("fmt.minutes", { minutes: m });
}

/** The spec fields (dotted paths such as `realtime_start.response.error_code`) that these
 *  capabilities rely on and whose own confidence is unknown. The capability's confidence label is
 *  the lowest of its commands, so it can read "vendor-doc" while one field inside is unknown:
 *  this says so. Empty when there is none. */
export function unknownFieldsNote(caps: readonly (CapabilityView | undefined)[]): string {
  const fields = [...new Set(caps.flatMap((cap) => (cap?.available ? [...(cap.unknownFields ?? [])] : [])))].sort();
  return fields.length === 0 ? "" : t("confidence.unknownFields", { fields: fields.join(", ") });
}

/** The footnote for values that depend on spec entries below "verified". Empty when all are
 *  verified. Each item is a label (already in the current language) and the capability it relies
 *  on; the confidence tag itself (community, unknown, ...) is data and stays as it is. */
export function confidenceNote(items: readonly (readonly [string, CapabilityView | undefined])[]): string {
  const parts = items
    .filter(([, cap]) => cap && cap.confidence !== "verified")
    .map(([label, cap]) => `${label} ${cap?.confidence}`);
  if (parts.length === 0) return "";
  return t("confidence.footnote", { parts: parts.join(", ") });
}
