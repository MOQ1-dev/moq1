// Export of the saved history: CSV (one file for workouts, one for sleep) and JSON (both).
// All pure text builders plus one small `download` helper for the browser.
//
// CSV follows RFC 4180: cells with a comma, quote, CR or LF are wrapped in quotes with inner
// quotes doubled; lines end with CRLF. A text cell that starts with = + - @ (or a tab or CR) would
// be run as a formula by a spreadsheet, so it gets a leading apostrophe. Numbers are not text and
// are written as they are (a negative number stays a number).

import { STAGE } from "./names";
import { HISTORY_SCHEMA, recordsOf, type SleepRecord, type WorkoutRecord } from "./records";
import type { StoredItem } from "./store";

export type Cell = string | number | boolean | null | undefined;

const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: Cell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  let text = String(value);
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(header: readonly string[], rows: readonly (readonly Cell[])[]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

const ZONES = [0, 1, 2, 3, 4, 5] as const;

export function workoutsCsv(workouts: readonly WorkoutRecord[]): string {
  const header = [
    "started_at", "ended_at", "duration_s", "active_s", "avg_hr", "max_hr_seen", "samples", "steps",
    ...ZONES.map((z) => `zone${z}_s`),
    "link_drops", "max_hr_setting",
  ];
  const rows = workouts.map((w) => [
    w.startedAt, w.endedAt, w.durationSec, w.activeSec, w.avgHr, w.maxHrSeen, w.samples, w.steps,
    ...ZONES.map((z) => w.zoneSec[z] ?? 0),
    w.linkDrops, w.maxHrSetting,
  ]);
  return toCsv(header, rows);
}

const NAMED_STAGES = [STAGE.light, STAGE.deep, STAGE.rem, STAGE.awake] as const;

export function sleepCsv(sleep: readonly SleepRecord[]): string {
  const header = ["date", "start", "end", "total_min", ...NAMED_STAGES.map((s) => `${s}_min`), "other_min"];
  const rows = sleep.map((n) => {
    const minutes = (stage: string) => n.stages.filter((s) => s.stage === stage).reduce((t, s) => t + s.minutes, 0);
    const named = NAMED_STAGES.reduce((t, s) => t + minutes(s), 0);
    return [n.date, n.start, n.end, n.totalMinutes, ...NAMED_STAGES.map(minutes), n.totalMinutes - named];
  });
  return toCsv(header, rows);
}

/** Both kinds as one JSON document (schema moq1.history.v1), oldest first. */
export function historyJson(items: readonly StoredItem[], exportedAt: Date = new Date()): string {
  const { workouts, sleep } = recordsOf(items);
  const doc = {
    schema: HISTORY_SCHEMA,
    exportedAt: exportedAt.toISOString(),
    workouts: workouts.reverse(),
    sleep: sleep.reverse(),
  };
  return `${JSON.stringify(doc, null, 2)}\n`;
}

export function workoutsCsvOf(items: readonly StoredItem[]): string {
  return workoutsCsv(recordsOf(items).workouts.reverse());
}

export function sleepCsvOf(items: readonly StoredItem[]): string {
  return sleepCsv(recordsOf(items).sleep.reverse());
}

/** Save text as a file through the browser. */
export function download(filename: string, mime: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
