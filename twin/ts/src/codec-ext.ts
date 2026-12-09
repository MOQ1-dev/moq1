// Helpers the twin needs on top of the SDK's generic codec: edge-case values, array sizes, the
// packet-log summary of a decoded packet, and lookups by UUID. They are functions over the SDK
// Codec and the spec, so no protocol knowledge lives here.
// Ports of the matching helpers in twin/core/codec.py.

import type { Characteristic, Codec, Decoded, FieldSpec, Framing } from "@moq1/sdk";
import { floatRepr, repr, setRepr, str } from "./py";

/** An edge case of a command as the spec carries it. */
export interface EdgeCase {
  readonly when?: string;
  readonly value?: number;
  readonly confidence?: string;
  readonly behaviour?: string;
}

/** The edge cases a spec node (a command, or the whole spec) carries. */
export function edgeCasesOf(node: unknown): readonly EdgeCase[] {
  return (node as { edge_cases?: readonly EdgeCase[] }).edge_cases ?? [];
}

/** The `value` of a command's edge case whose `when` matches exactly, or null. */
export function edgeCaseValue(codec: Codec, command: string, when: string): number | null {
  for (const c of edgeCasesOf(codec.command(command))) {
    if (c.when === when && c.value !== undefined) return Math.trunc(c.value);
  }
  return null;
}

/** Every edge case of `command` whose `when` starts with `whenPrefix` and that has a `value`:
 *  value -> [snake-case key of the `when` text, confidence]. */
export function edgeCaseValues(
  codec: Codec,
  command: string,
  whenPrefix: string,
): Map<number, [string, string]> {
  const out = new Map<number, [string, string]>();
  for (const c of edgeCasesOf(codec.command(command))) {
    const when = String(c.when ?? "");
    if (when.startsWith(whenPrefix) && c.value !== undefined) {
      const key = when
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "");
      out.set(Math.trunc(c.value), [key, c.confidence ?? "unknown"]);
    }
  }
  return out;
}

/** The item count of an array field of one packet kind of a command's answer. */
export function arrayCount(codec: Codec, command: string, kind: string, name: string): number {
  return Math.trunc(Number(codec.fieldSpec(command, "response", name, kind).count));
}

/** The characteristic with this UUID (any case), if the spec has it. */
export function charByUuid(codec: Codec, uuid: string): Characteristic | undefined {
  return codec.charByUuid(uuid);
}

/** The framing whose write characteristic has this UUID. */
export function framingForWriteUuid(codec: Codec, uuid: string): Framing | undefined {
  const ch = codec.charByUuid(uuid);
  if (!ch) return undefined;
  return Object.values(codec.framings).find((f) => f.writeRef === ch.ref);
}

/** UUID of the characteristic a framing's answers arrive on. */
export function notifyUuid(codec: Codec, framing: Framing): string {
  return codec.notifyCharacteristic(framing).uuid;
}

/** The fields of one layout of a command: its request, or the packet kind (or plain response) of
 *  its answer. */
export function layoutFields(codec: Codec, command: string, kind: string): readonly FieldSpec[] {
  const cmd = codec.command(command);
  if (kind === "request") return cmd.request?.fields ?? [];
  const block = cmd.response ?? {};
  if (block.packets && block.packets.length > 0) {
    return block.packets.find((p) => p.kind === kind)?.fields ?? [];
  }
  return block.fields ?? [];
}

/** repr() of a decoded value of a field, the way Python shows what the codec returns: a scaled
 *  integer is a float, flags are a set, records are dicts. */
function fieldRepr(value: unknown, f: FieldSpec | undefined): string {
  if (f === undefined) return repr(value);
  if (f.type === "flags" && Array.isArray(value)) return setRepr(value as string[]);
  if (f.scale !== undefined && typeof value === "number") return floatRepr(value);
  if (f.type === "records" && Array.isArray(value)) {
    const inner = f.fields ?? [];
    const items = value.map((rec) => {
      const entries = Object.entries(rec as Record<string, unknown>).map(
        ([k, v]) => `${repr(k)}: ${fieldRepr(v, inner.find((x) => x.name === k))}`,
      );
      return `{${entries.join(", ")}}`;
    });
    return `[${items.join(", ")}]`;
  }
  return repr(value);
}

/** The one-line summary the packet log shows for a decoded packet (Decoded.summary() in Python):
 *  `command kind name=value ...`, flags as {a,b}, arrays of more than four items as a count. */
export function summarize(codec: Codec, d: Decoded): string {
  const fields = layoutFields(codec, d.command, d.kind);
  const parts: string[] = [];
  for (const [k, v] of Object.entries(d.fields)) {
    const f = fields.find((x) => x.name === k);
    let text: string;
    if (f?.type === "flags" && Array.isArray(v)) text = `{${[...(v as string[])].sort().join(",")}}`;
    else if (Array.isArray(v) && v.length > 4) text = `[${v.length} items]`;
    else if (typeof v === "string") text = str(v);
    else text = fieldRepr(v, f);
    parts.push(`${k}=${text}`);
  }
  return `${d.command} ${d.kind} ${parts.join(" ")}`;
}
