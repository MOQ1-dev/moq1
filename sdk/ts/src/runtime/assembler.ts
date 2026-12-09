// Hand-written. Client-side assembly of multi-packet answers, driven by the spec's
// `multi_packet` block (mirrors twin/core/assembler.py).
//
// Rules read from the spec (mode: sequence):
// - `index_field` "kind.field": the packets that carry an index count up by one;
// - `count_field` "kind.field": how many packets there are; when that kind is also the index
//   kind, the count covers the indexed packets only (first index zero); otherwise it counts every
//   packet before and including the indexed ones (a header takes index zero);
// - end condition "packet_index == packet_count - 1": the last packet ends the answer;
// - a `no_data` packet kind as the first packet is a complete, empty answer.

import type { Codec } from "./codec";
import { AssemblyError, type Decoded, type FieldValues } from "./types";

const END_CONDITION = "packet_index == packet_count - 1";
const FIXED_END = /^packet_index == (\d+)\b/;

export interface Assembled {
  readonly command: string;
  readonly noData: boolean;
  readonly packets: readonly Decoded[];
  readonly byKind: Readonly<Record<string, readonly FieldValues[]>>;
  /** Array fields concatenated in packet order; scalar fields of kinds that occur once. */
  readonly merged: Readonly<Record<string, unknown>>;
}

function split(ref: string): [string, string] {
  const at = ref.indexOf(".");
  return at < 0 ? [ref, ""] : [ref.slice(0, at), ref.slice(at + 1)];
}

/** Feed packets one at a time; `feed` returns true when the answer is complete. */
export class Assembler {
  readonly packets: Decoded[] = [];
  noData = false;
  done = false;
  private readonly indexKind: string;
  private readonly indexName: string;
  private readonly countKind: string;
  private readonly countName: string;
  private readonly indexedKinds: Set<string>;
  private readonly leadKinds: Set<string>;
  private readonly endIndex: number | null = null;
  private count: number | null = null;
  private expected: number | null = null;

  constructor(
    private readonly codec: Codec,
    readonly command: string,
    private readonly framing?: string,
  ) {
    const cmd = codec.command(command);
    const resp = cmd.response ?? {};
    const mp = resp.multi_packet;
    if (!resp.packets || resp.packets.length === 0 || !mp) {
      throw new AssemblyError(`${command} does not have a multi-packet answer`);
    }
    if (mp.mode !== "sequence") {
      throw new AssemblyError(`${command}: multi_packet mode ${JSON.stringify(mp.mode)} is not supported`);
    }
    const cond = String(mp.end_condition ?? "");
    if (cond !== END_CONDITION) {
      const m = FIXED_END.exec(cond); // e.g. "packet_index == 4 (one client stops there)"
      if (!m || mp.count_field !== undefined) {
        throw new AssemblyError(`${command}: unsupported end_condition ${JSON.stringify(cond)}`);
      }
      this.endIndex = Number(m[1]);
    }
    [this.indexKind, this.indexName] = split(mp.index_field ?? "");
    [this.countKind, this.countName] = split(mp.count_field ?? "");
    this.indexedKinds = new Set(
      resp.packets
        .filter((p) => p.fields.some((f) => f.name === this.indexName))
        .map((p) => p.kind),
    );
    // kinds that open an answer (a header): not indexed and not no_data
    this.leadKinds = new Set(
      resp.packets.filter((p) => !this.indexedKinds.has(p.kind) && p.kind !== "no_data").map((p) => p.kind),
    );
  }

  feed(packet: ArrayLike<number>): boolean {
    if (this.done) throw new AssemblyError(`${this.command}: packet after the end of the answer`);
    const d = this.codec.decode(packet, { direction: "response", framing: this.framing });
    if (d.command !== this.command) {
      throw new AssemblyError(`expected ${this.command} packet, got ${d.command}`);
    }
    if (d.kind === "no_data") {
      if (this.packets.length > 0) {
        throw new AssemblyError(`${this.command}: no_data packet in the middle of an answer`);
      }
      this.packets.push(d);
      this.noData = this.done = true;
      return true;
    }
    if (this.packets.length === 0 && this.leadKinds.size > 0 && !this.leadKinds.has(d.kind)) {
      throw new AssemblyError(
        `${this.command}: answer must start with one of ${[...this.leadKinds].sort().join(", ")}, ` +
          `got ${JSON.stringify(d.kind)} (missing header?)`,
      );
    }
    const before = this.packets.length;
    this.packets.push(d);
    if (d.kind === this.countKind && this.countName in d.fields) {
      this.count = Number(d.fields[this.countName]);
    }
    if (this.indexedKinds.has(d.kind)) {
      const idx = Number(d.fields[this.indexName]);
      if (this.expected === null) this.expected = this.countKind === this.indexKind ? 0 : before;
      if (idx !== this.expected) {
        throw new AssemblyError(
          `${this.command}: out of order, expected packet index ${this.expected}, got ${idx}`,
        );
      }
      this.expected += 1;
      const last = this.count !== null ? this.count - 1 : this.endIndex;
      if (last !== null && idx === last) this.done = true;
    }
    return this.done;
  }

  result(): Assembled {
    if (!this.done) {
      const got = this.expected ?? 0;
      throw new AssemblyError(
        `${this.command}: incomplete, got ${this.packets.length} packet(s), ` +
          `next index ${got}, expected count ${this.count}`,
      );
    }
    const byKind: Record<string, FieldValues[]> = {};
    const kindCounts: Record<string, number> = {};
    for (const d of this.packets) {
      kindCounts[d.kind] = (kindCounts[d.kind] ?? 0) + 1;
      (byKind[d.kind] ??= []).push(d.fields);
    }
    const merged: Record<string, unknown> = {};
    for (const d of this.packets) {
      for (const [k, v] of Object.entries(d.fields)) {
        if (Array.isArray(v)) {
          if (v.length > 0 && typeof v[0] === "object" && v[0] !== null) continue;
          const list = (merged[k] ??= []) as unknown[];
          list.push(...v);
        } else if (kindCounts[d.kind] === 1 && !(k in merged)) {
          merged[k] = v;
        }
      }
    }
    return { command: this.command, noData: this.noData, packets: [...this.packets], byKind, merged };
  }
}

/** Assemble a complete answer; throws AssemblyError when it is wrong or incomplete. */
export function assemble(
  codec: Codec,
  command: string,
  packets: readonly ArrayLike<number>[],
  framing?: string,
): Assembled {
  const asm = new Assembler(codec, command, framing);
  for (const p of packets) asm.feed(p);
  return asm.result();
}

/** Join notification chunks of a length-prefixed framing into complete messages. Throws
 *  AssemblyError when bytes are left over (a chunk is missing) or nothing completes. */
export function reassemble(
  codec: Codec,
  chunks: readonly ArrayLike<number>[],
  framing?: string,
): Uint8Array[] {
  const asm = codec.reassembler(framing);
  const out: Uint8Array[] = [];
  for (const c of chunks) out.push(...asm.feed(c));
  if (asm.pending > 0 || out.length === 0) {
    throw new AssemblyError(`incomplete message, ${asm.pending} byte(s) left over`);
  }
  return out;
}
