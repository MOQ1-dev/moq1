// Turns decoded packets into plain values the UI uses. Pure functions, no I/O.

import type { Decoded, FieldValues } from "@moq1/sdk";
import { CMD, LIVE_ERROR, REPORT, type Measurement } from "./names";

export interface BatteryReading {
  level: number;
  charging: boolean;
}

export interface LiveReading {
  measurement: string;
  /** "ok", "not_worn", "temporary_error" or the raw number when the spec does not name it. */
  error: string | number;
  /** bpm for heart rate, percent for SpO2, an unspecified unit for HRV. 0 means no reading yet. */
  value: number;
}

export interface ActivityReading {
  steps: number;
  calories: number;
  distance: number;
}

export interface SleepStage {
  /** Stage name from the spec, or the raw number when the spec has no name for it. */
  stage: string | number;
  minutes: number;
}

export interface SleepNight {
  daysAgo: number;
  /** Minutes after midnight. */
  startMin: number;
  endMin: number;
  stages: SleepStage[];
}

function num(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

function obj(v: unknown): FieldValues {
  return typeof v === "object" && v !== null ? (v as FieldValues) : {};
}

export function batteryOf(d: Decoded): BatteryReading | undefined {
  const isAnswer = d.command === CMD.battery;
  const isReport = d.command === CMD.report && d.kind === REPORT.battery;
  if (!isAnswer && !isReport) return undefined;
  if (typeof d.fields.level !== "number") return undefined;
  return { level: d.fields.level, charging: d.fields.charging === true };
}

export function liveOf(d: Decoded): LiveReading | undefined {
  if (d.command !== CMD.realtimeStart) return undefined;
  const error = d.fields.error_code;
  return {
    measurement: String(d.fields.data_type),
    error: typeof error === "number" || typeof error === "string" ? error : LIVE_ERROR.ok,
    value: num(d.fields.value),
  };
}

export function activityOf(d: Decoded): ActivityReading | undefined {
  if (d.command !== CMD.report || d.kind !== REPORT.liveActivity) return undefined;
  return { steps: num(d.fields.steps), calories: num(d.fields.calories), distance: num(d.fields.distance) };
}

export function sleepOf(d: Decoded): SleepNight[] {
  if (d.command !== CMD.sleepHistory) return [];
  const days = Array.isArray(d.fields.days) ? d.fields.days : [];
  return days.map((raw) => {
    const day = obj(raw);
    const stages = Array.isArray(day.stages) ? day.stages : [];
    return {
      daysAgo: num(day.days_ago),
      startMin: num(day.sleep_start),
      endMin: num(day.sleep_end),
      stages: stages.map((s) => {
        const st = obj(s);
        const stage = st.stage;
        return { stage: typeof stage === "string" || typeof stage === "number" ? stage : 0, minutes: num(st.minutes) };
      }),
    };
  });
}

/** The set_time request values for a wall-clock time (local time; the spec leaves the time zone
 *  open, see the README). */
export function clockValues(now: Date): FieldValues {
  return {
    year: now.getFullYear() - 2000,
    month: now.getMonth() + 1,
    day: now.getDate(),
    hour: now.getHours(),
    minute: now.getMinutes(),
    second: now.getSeconds(),
  };
}

/** The live-measurement request for a measurement and action. */
export function liveRequest(measurement: Measurement, action: string): FieldValues {
  return { data_type: measurement, action };
}
