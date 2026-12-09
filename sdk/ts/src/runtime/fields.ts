// Hand-written. Field codec: turns field specs into values and back. Mirrors the semantics of
// the twin's Python codec (twin/core/codec.py). Everything specific to a protocol comes from the
// field specs; nothing is defined here except what the spec schema itself defines (type names).
//
// Values: numbers for integer types (times `scale` when the spec has one) and bcd (decimal value),
// booleans for bool, the enum NAME for enum when the byte is listed (else the raw number),
// a sorted array of bit names for flags (an unnamed set bit shows as bitN), Uint8Array for
// bytes, string for utf8, arrays for array, arrays of objects for records.

import { hex0x, messageRepr, pyQuote } from "./bytes";
import {
  CodecError,
  type ByteOrder,
  type FieldSpec,
  type FieldValues,
  type ScalarType,
} from "./types";

const INT_TYPES: Readonly<Record<string, { size: number; signed: boolean }>> = {
  u8: { size: 1, signed: false },
  u16: { size: 2, signed: false },
  u24: { size: 3, signed: false },
  u32: { size: 4, signed: false },
  i8: { size: 1, signed: true },
  i16: { size: 2, signed: true },
  i32: { size: 4, signed: true },
};
const ONE_BYTE_TYPES = ["bcd", "bool", "enum", "flags"];

export function isIntType(t: string): boolean {
  return t in INT_TYPES;
}

export function scalarSize(t: string): number {
  const info = INT_TYPES[t];
  if (info) return info.size;
  if (ONE_BYTE_TYPES.includes(t)) return 1;
  throw new CodecError(`type ${pyQuote(t)} is not a scalar type`);
}

function numberMap(source: Readonly<Record<string, string>> | undefined): Map<number, string> {
  const out = new Map<number, string>();
  for (const [k, v] of Object.entries(source ?? {})) out.set(Number(k), String(v));
  return out;
}

function orderOf(f: FieldSpec, fallback: ByteOrder): ByteOrder {
  return f.endian ?? fallback;
}

/** Read an unsigned or signed integer of `size` bytes. */
export function readInt(
  data: ArrayLike<number>,
  off: number,
  size: number,
  order: ByteOrder,
  signed: boolean,
): number {
  let value = 0;
  for (let i = 0; i < size; i++) {
    const byte = data[order === "little" ? off + size - 1 - i : off + i] as number;
    value = value * 256 + byte;
  }
  if (signed && value >= 2 ** (8 * size - 1)) value -= 2 ** (8 * size);
  return value;
}

export function decodeScalar(
  t: string,
  f: Pick<FieldSpec, "name" | "values" | "bits">,
  data: ArrayLike<number>,
  off: number,
  order: ByteOrder,
): unknown {
  const size = scalarSize(t);
  if (off + size > data.length) {
    throw new CodecError(`field ${pyQuote(f.name)} at ${off} runs past the end of the packet`);
  }
  const info = INT_TYPES[t];
  if (info) return readInt(data, off, size, order, info.signed);
  const b = data[off] as number;
  if (t === "bcd") {
    const hi = b >> 4;
    const lo = b & 15;
    if (hi > 9 || lo > 9) {
      throw new CodecError(`field ${pyQuote(f.name)}: ${hex0x(b)} is not valid BCD`);
    }
    return hi * 10 + lo;
  }
  if (t === "bool") return b !== 0;
  if (t === "enum") return numberMap(f.values).get(b) ?? b;
  if (t === "flags") {
    const bits = numberMap(f.bits);
    const names: string[] = [];
    for (let i = 0; i < 8; i++) {
      if (b & (1 << i)) names.push(bits.get(i) ?? `bit${i}`);
    }
    return names.sort();
  }
  throw new CodecError(`unsupported scalar type ${pyQuote(t)}`);
}

/** Round half to even, like Python's round(). */
function roundHalfEven(x: number): number {
  const lower = Math.floor(x);
  const diff = x - lower;
  if (diff < 0.5) return lower;
  if (diff > 0.5) return lower + 1;
  return lower % 2 === 0 ? lower : lower + 1;
}

function intBytes(
  value: number,
  size: number,
  order: ByteOrder,
  signed: boolean,
  name: string,
  t: string,
): number[] {
  const span = 2 ** (8 * size);
  const min = signed ? -span / 2 : 0;
  const max = signed ? span / 2 - 1 : span - 1;
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new CodecError(`field ${pyQuote(name)}: ${value} does not fit ${t}`);
  }
  let rest = value < 0 ? value + span : value;
  const bigEndian: number[] = [];
  for (let i = 0; i < size; i++) {
    bigEndian.unshift(rest % 256);
    rest = Math.floor(rest / 256);
  }
  return order === "big" ? bigEndian : bigEndian.reverse();
}

export function encodeScalar(
  t: string,
  f: Pick<FieldSpec, "name" | "values" | "bits">,
  value: unknown,
  order: ByteOrder,
): number[] {
  const name = f.name;
  const info = INT_TYPES[t];
  if (info) {
    if (typeof value !== "number") {
      throw new CodecError(`field ${pyQuote(name)}: expected a number, got ${messageRepr(value)}`);
    }
    return intBytes(Math.trunc(value), info.size, order, info.signed, name, t);
  }
  if (t === "bcd") {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 99) {
      throw new CodecError(`field ${pyQuote(name)}: ${messageRepr(value)} is not a BCD value (0-99)`);
    }
    return [Math.floor(value / 10) * 16 + (value % 10)];
  }
  if (t === "bool") return [value ? 1 : 0];
  if (t === "enum") {
    if (typeof value === "string") {
      for (const [byte, label] of numberMap(f.values)) {
        if (label === value) return [byte];
      }
      const known = messageRepr([...numberMap(f.values).values()].sort());
      throw new CodecError(`field ${pyQuote(name)}: ${pyQuote(value)} is not one of ${known}`);
    }
    if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255) {
      return [value];
    }
    throw new CodecError(`field ${pyQuote(name)}: bad enum value ${messageRepr(value)}`);
  }
  if (t === "flags") {
    const reverse = new Map<string, number>();
    for (const [bit, label] of numberMap(f.bits)) reverse.set(label, bit);
    let b = 0;
    for (const n of value as Iterable<string>) {
      const bit = reverse.get(n);
      if (bit !== undefined) {
        b |= 1 << bit;
      } else if (typeof n === "string" && /^bit\d+$/.test(n)) {
        b |= 2 ** Number(n.slice(3));
      } else {
        throw new CodecError(`field ${pyQuote(name)}: unknown flag ${messageRepr(n)}`);
      }
    }
    if (b > 255) throw new CodecError(`field ${pyQuote(name)}: flag bit out of range`);
    return [b];
  }
  throw new CodecError(`unsupported scalar type ${pyQuote(t)}`);
}

function checkRange(f: FieldSpec, value: unknown): void {
  const range = f.range;
  if (range && typeof value === "number") {
    const low = range[0] as number;
    const high = range[1] as number;
    if (!(low <= value && value <= high)) {
      throw new CodecError(`field ${pyQuote(f.name)}: ${value} outside range [${range.join(", ")}]`);
    }
  }
}

// --------------------------------------------------------------------------- decoding

/** Decode every field of a layout from `data` (offsets relative to `base`). `lenient` leaves out
 *  a field that starts past the end (a short request). */
export function decodeFields(
  fields: readonly FieldSpec[],
  data: Uint8Array,
  order: ByteOrder,
  end: number,
  base = 0,
  lenient = false,
): FieldValues {
  const out: FieldValues = {};
  for (const f of fields) {
    if (lenient && base + f.offset >= data.length) continue;
    out[f.name] = decodeField(f, data, order, end, base, out);
  }
  return out;
}

function decodeField(
  f: FieldSpec,
  data: Uint8Array,
  order: ByteOrder,
  end: number,
  base: number,
  ctx: FieldValues,
): unknown {
  const t = f.type;
  const off = base + f.offset;
  const ord = orderOf(f, order);
  if (isIntType(t) || ONE_BYTE_TYPES.includes(t)) {
    const value = decodeScalar(t, f, data, off, ord);
    if (f.scale !== undefined && isIntType(t)) return (value as number) * f.scale;
    return value;
  }
  if (t === "bytes" || t === "utf8") {
    const length = f.length ?? end - off;
    if (off + length > data.length) {
      throw new CodecError(`field ${pyQuote(f.name)} runs past the end of the packet`);
    }
    const raw = data.slice(off, off + length);
    if (t === "bytes") return raw;
    let stop = raw.length;
    while (stop > 0 && raw[stop - 1] === 0) stop--;
    return new TextDecoder("utf-8", { ignoreBOM: true }).decode(raw.subarray(0, stop));
  }
  if (t === "array") {
    const count = f.count ?? (ctx[f.count_from as string] as number);
    const item = f.item as ScalarType;
    const size = scalarSize(item);
    const out: unknown[] = [];
    for (let i = 0; i < Number(count); i++) out.push(decodeScalar(item, f, data, off + i * size, ord));
    return out;
  }
  if (t === "records") return decodeRecords(f, data, ord, end, off, ctx);
  throw new CodecError(`field ${pyQuote(f.name)}: unknown type ${pyQuote(t)}`);
}

function recordCount(f: FieldSpec, ctx: FieldValues, size: number | null, room: number): number {
  if (f.count !== undefined) return f.count;
  if (f.count_from !== undefined) return Number(ctx[f.count_from]);
  let space = room;
  if (f.length_from !== undefined) space = Number(ctx[f.length_from]) + (f.length_adjust ?? 0);
  return size ? Math.max(0, Math.floor(space / size)) : 0;
}

function decodeRecords(
  f: FieldSpec,
  data: Uint8Array,
  order: ByteOrder,
  end: number,
  off: number,
  ctx: FieldValues,
): FieldValues[] {
  const inner = f.fields as readonly FieldSpec[];
  const fixed = f.record_size !== undefined ? f.record_size : null;
  const n = recordCount(f, ctx, fixed, end - off);
  const out: FieldValues[] = [];
  let pos = off;
  for (let i = 0; i < n; i++) {
    let size: number;
    if (fixed !== null) {
      size = fixed;
    } else {
      const src = f.record_size_from as string;
      const sub = inner.find((x) => x.name === src);
      const raw = sub ? decodeField(sub, data, order, end, pos, {}) : ctx[src];
      size = Number(raw) + (f.record_size_adjust ?? 0);
    }
    out.push(decodeFields(inner, data, order, end, pos));
    pos += size;
  }
  return out;
}

// --------------------------------------------------------------------------- encoding

function encodeRecords(
  f: FieldSpec,
  value: readonly FieldValues[],
  order: ByteOrder,
  ctx: FieldValues,
): number[] {
  const out: number[] = [];
  let pos = 0;
  for (const rec of value) {
    let size: number;
    if (f.record_size !== undefined) {
      size = f.record_size;
    } else {
      const src = f.record_size_from as string;
      size = Number(rec[src] ?? ctx[src] ?? 0) + (f.record_size_adjust ?? 0);
    }
    while (out.length < pos + size) out.push(0);
    encodeFieldsInto(f.fields as readonly FieldSpec[], rec, out, order, pos, null);
    pos += size;
  }
  return out;
}

function fieldBytes(f: FieldSpec, value: unknown, order: ByteOrder, ctx: FieldValues): number[] {
  const t = f.type;
  const ord = orderOf(f, order);
  checkRange(f, value);
  if (isIntType(t) || ONE_BYTE_TYPES.includes(t)) {
    let v = value;
    if (f.scale !== undefined && isIntType(t)) v = roundHalfEven(Number(value) / f.scale);
    return encodeScalar(t, f, v, ord);
  }
  let raw: number[];
  if (t === "bytes") {
    raw = Array.from(value as ArrayLike<number>);
  } else if (t === "utf8") {
    raw = Array.from(new TextEncoder().encode(String(value)));
  } else if (t === "array") {
    const items = value as readonly unknown[];
    const count = f.count ?? (ctx[f.count_from as string] as number | undefined) ?? items.length;
    if (items.length !== Number(count)) {
      throw new CodecError(`field ${pyQuote(f.name)}: needs ${count} items, got ${items.length}`);
    }
    return items.flatMap((v) => encodeScalar(f.item as ScalarType, f, v, ord));
  } else if (t === "records") {
    return encodeRecords(f, value as readonly FieldValues[], ord, ctx);
  } else {
    throw new CodecError(`field ${pyQuote(f.name)}: unknown type ${pyQuote(t)}`);
  }
  if (f.length !== undefined) {
    if (raw.length > f.length) {
      throw new CodecError(`field ${pyQuote(f.name)}: ${raw.length} bytes exceed length ${f.length}`);
    }
    while (raw.length < f.length) raw.push(0);
  }
  return raw;
}

/** Write `values` into `buf` (grown with zeros as needed). A field without a value takes its
 *  `const`; count fields of arrays and records are filled from the data when absent. `limit`
 *  is the end of the payload in a fixed packet (null when unbounded). */
export function encodeFieldsInto(
  fields: readonly FieldSpec[],
  values: FieldValues,
  buf: number[],
  order: ByteOrder,
  base: number,
  limit: number | null,
): void {
  const names = new Set(fields.map((f) => f.name));
  const extra = Object.keys(values).filter((k) => !names.has(k));
  if (extra.length > 0) {
    throw new CodecError(
      `unknown field(s) ${messageRepr(extra.sort())}; layout has ${messageRepr([...names].sort())}`,
    );
  }
  const ctx: FieldValues = { ...values };
  for (const f of fields) {
    const src = f.count_from;
    if (src && !Object.hasOwn(ctx, src) && Object.hasOwn(values, f.name)) {
      ctx[src] = (values[f.name] as readonly unknown[]).length;
    }
  }
  for (const f of fields) {
    let v: unknown;
    if (Object.hasOwn(values, f.name)) v = values[f.name];
    else if (f.const !== undefined) v = f.const;
    else if (Object.hasOwn(ctx, f.name)) v = ctx[f.name];
    else continue;
    const raw = fieldBytes(f, v, order, ctx);
    const off = base + f.offset;
    if (limit !== null && off + raw.length > limit) {
      throw new CodecError(
        `field ${pyQuote(f.name)} does not fit in the payload (ends at ${off + raw.length})`,
      );
    }
    while (buf.length < off + raw.length) buf.push(0);
    for (let i = 0; i < raw.length; i++) buf[off + i] = raw[i] as number;
  }
}
