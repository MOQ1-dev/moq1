// The measurements screen, without the drawing: which measures to list for a device, and what to
// send to change one setting. Everything about the bytes comes from the SDK's `measuresFor`
// (command names, field names, the on and off values and the interval choices); nothing here
// knows a command id.

import type { FieldValues, Measure } from "@moq1/sdk";
import { SETTINGS } from "./names";

/** A measure's support flag is `set_time.<field>` (a bool) or `set_time.<flags field>.<bit name>`
 *  (a set of named bits). `true` and `false` are what the device said; `null` means it did not say
 *  (no flag in the spec, no answer yet, or a field this answer does not have). */
export function supportOf(flag: string | null, setTime: FieldValues | undefined): boolean | null {
  if (flag === null || setTime === undefined) return null;
  const [command, field, bit] = flag.split(".");
  if (command !== "set_time" || !field) return null;
  const value = setTime[field];
  if (bit === undefined) return typeof value === "boolean" ? value : null;
  return Array.isArray(value) ? value.includes(bit) : null;
}

export interface ListOptions {
  /** The brand shows medical and sensitive measures (`medicalMeasures` in brand.json). */
  medical: boolean;
}

/** The measures to list: the device's own, minus the ones its set_time answer says it does not
 *  have, minus medical and sensitive ones unless the brand turned them on, minus the history logs
 *  that have no setting (steps and sleep have their own screens and nothing to switch). */
export function listedMeasures(measures: readonly Measure[], setTime: FieldValues | undefined, options: ListOptions): Measure[] {
  return measures.filter((m) => {
    if ((m.tags.medical || m.tags.sensitive) && !options.medical) return false;
    if (supportOf(m.supportFlag, setTime) === false) return false;
    if (m.kind === "history" && m.settings === null) return false;
    return true;
  });
}

/** Does the screen show the "estimates, not medical" notice? */
export function hasEstimates(listed: readonly Measure[]): boolean {
  return listed.some((m) => m.tags.estimate);
}

/** What a settings read said about one measure. */
export interface SettingState {
  enabled: boolean | null;
  interval: number | null;
}

/** Read the state out of the decoded answer of the settings command. An answer with an enabled
 *  value that is neither the on nor the off value gives `null` (unknown). */
export function readState(measure: Measure, fields: FieldValues): SettingState {
  const s = measure.settings;
  if (!s) return { enabled: null, interval: null };
  const raw = fields[s.enabledField];
  const enabled = raw === s.onValue ? true : raw === s.offValue ? false : null;
  const interval = s.intervalField !== null && typeof fields[s.intervalField] === "number" ? (fields[s.intervalField] as number) : null;
  return { enabled, interval };
}

/** The request of a settings read. */
export function readRequest(): FieldValues {
  return { [SETTINGS.actionField]: SETTINGS.read };
}

/** The request of a settings write. A write replaces the whole setting, so every request field the
 *  last read also carried (anything else the setting holds) is sent back as it was, and only the
 *  enabled value and the interval change. A new interval must be one of the measure's choices; with
 *  none given the read one is kept, or, when it is not a choice, the last (longest) choice. */
export function writeRequest(
  measure: Measure,
  last: FieldValues,
  requestFields: readonly string[],
  change: { enabled: boolean; interval?: number },
): FieldValues {
  const s = measure.settings;
  if (!s) throw new Error(`${measure.key} has no settings in the spec`);
  const out: FieldValues = {};
  for (const name of requestFields) if (Object.hasOwn(last, name)) out[name] = last[name];
  out[SETTINGS.actionField] = SETTINGS.write;
  out[s.enabledField] = change.enabled ? s.onValue : s.offValue;
  if (s.intervalField !== null && s.intervalChoices && s.intervalChoices.length > 0) {
    const choices = s.intervalChoices;
    const wanted = change.interval ?? (typeof last[s.intervalField] === "number" ? (last[s.intervalField] as number) : undefined);
    out[s.intervalField] = wanted !== undefined && choices.includes(wanted) ? wanted : (choices[choices.length - 1] as number);
  }
  return out;
}
