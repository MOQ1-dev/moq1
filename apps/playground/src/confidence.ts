// The confidence tag of a command in the packet log: the lowest confidence among the fields the
// spec gives for it. Types only from the SDK, so this file adds no spec data to the page's own code.

import type { CommandSpec, Confidence, FieldSpec, Spec } from "@moq1/sdk";

/** Lowest first. `community` and `vendor-doc` are both below `verified`; the order between the two
 *  is only a convention so that the result is always the same. */
export const CONFIDENCE_ORDER: readonly Confidence[] = ["unknown", "community", "vendor-doc", "verified"];

function rank(c: Confidence): number {
  return CONFIDENCE_ORDER.indexOf(c);
}

function fieldConfidences(fields: readonly FieldSpec[] | undefined, out: Confidence[]): void {
  for (const f of fields ?? []) {
    if (f.confidence) out.push(f.confidence);
    fieldConfidences(f.fields, out);
  }
}

/** Every confidence stated on the fields of a command (request, response, packet kinds). */
export function commandFieldConfidences(cmd: CommandSpec): Confidence[] {
  const out: Confidence[] = [];
  fieldConfidences(cmd.request?.fields, out);
  fieldConfidences(cmd.response?.fields, out);
  for (const p of cmd.response?.packets ?? []) fieldConfidences(p.fields, out);
  return out;
}

/** The lowest confidence among the command's fields. When the spec states none on the fields, the
 *  command's own confidence; null when it states nothing at all. */
export function lowestConfidence(cmd: CommandSpec): Confidence | null {
  const all = commandFieldConfidences(cmd);
  if (all.length === 0) return cmd.confidence ?? null;
  return all.reduce((lo, c) => (rank(c) < rank(lo) ? c : lo));
}

/** A lookup by command name over a spec's commands and notifications. */
export function confidenceLookup(spec: Spec): (command: string | null) => Confidence | null {
  const byName = new Map<string, Confidence | null>();
  for (const cmd of [...spec.commands, ...spec.notifications]) {
    if (!byName.has(cmd.name)) byName.set(cmd.name, lowestConfidence(cmd));
  }
  return (command) => (command === null ? null : (byName.get(command) ?? null));
}
