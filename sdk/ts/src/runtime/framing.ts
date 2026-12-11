// Hand-written. Framings: how a command or answer is laid out on the wire. Every number comes
// from the framing spec; the only thing defined here is how to compute a checksum by NAME.

import { hex0x, pyQuote } from "./bytes";
import { decodeScalar, encodeFieldsInto } from "./fields";
import {
  CodecError,
  FramingError,
  type ByteOrder,
  type FieldSpec,
  type FieldValues,
  type FramingSpec,
} from "./types";

type ChecksumFn = (data: ArrayLike<number>, first: number, last: number) => number;

/** Checksum algorithms by the name the spec uses. An algorithm the spec marks as unknown is
 *  simply not here: the check is then neither written nor verified. */
const CHECKSUMS: Readonly<Record<string, ChecksumFn>> = {
  sum8: (data, first, last) => {
    let sum = 0;
    for (let i = first; i <= last && i < data.length; i++) sum += data[i] as number;
    return sum % 256;
  },
  // CRC-16/MODBUS: the standard parameters of that named algorithm (initial value 65535, i.e.
  // 0xFFFF, reflected polynomial 40961, i.e. 0xA001, no final XOR), not protocol constants.
  "crc16-modbus": (data, first, last) => {
    let crc = 65535;
    for (let i = first; i <= last && i < data.length; i++) {
      crc ^= data[i] as number;
      for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 40961 : crc >>> 1;
    }
    return crc;
  },
};

/** Checksum of the covered bytes (inclusive range); null when the algorithm is unknown. For a
 *  length-prefixed framing whose spec says `covers: payload`, pass the payload and the range
 *  `[0, length - 1]`. */
export function checksum(
  data: ArrayLike<number>,
  algorithm: string,
  covers: readonly [number, number],
): number | null {
  const fn = CHECKSUMS[algorithm];
  return fn ? fn(data, covers[0], covers[1]) : null;
}

export abstract class Framing {
  abstract readonly kind: "fixed" | "length-prefixed";
  readonly writeRef: string | undefined;
  readonly notifyRef: string | undefined;
  readonly byteOrder: ByteOrder;

  constructor(
    readonly name: string,
    readonly spec: FramingSpec,
  ) {
    this.writeRef = spec.write;
    this.notifyRef = spec.notify;
    this.byteOrder = spec.byte_order ?? "little";
  }

  /** A packet with nothing in it but the command id: the buffer fields are written into. */
  abstract blank(commandId: number): number[];
  abstract check(data: Uint8Array): void;
  abstract commandOf(data: Uint8Array): number;
  /** Highest usable byte index + 1 for fields, or null when unbounded. */
  payloadLimit(): number | null {
    return null;
  }
  endOfPayload(data: Uint8Array): number {
    return data.length;
  }
  /** The part field offsets count from (the whole packet for fixed framing). */
  body(data: Uint8Array): Uint8Array {
    return data;
  }
  unknownFields(): string[] {
    return [];
  }
}

export class FixedFraming extends Framing {
  readonly kind = "fixed" as const;
  readonly length: number;
  readonly commandOffset: number;
  readonly payloadOffset: number;
  readonly payloadLength: number;
  readonly padding: number;
  readonly checksumAlgorithm: string;
  readonly checksumOffset: number | null;
  readonly checksumCovers: readonly [number, number];
  readonly checksumKnown: boolean;
  /** The error flag of the command byte from the spec; 0 when the spec names none. */
  readonly errorFlagMask: number;

  constructor(name: string, spec: FramingSpec) {
    super(name, spec);
    this.errorFlagMask = spec.error_flag?.mask ?? 0;
    this.length = spec.packet_length as number;
    this.commandOffset = spec.command_offset ?? 0;
    this.payloadOffset = spec.payload?.offset ?? 1;
    this.payloadLength = spec.payload?.length ?? this.length - 2;
    this.padding = spec.padding ?? 0;
    const cs = spec.checksum;
    this.checksumAlgorithm = cs?.algorithm ?? "unknown";
    this.checksumOffset = cs?.offset ?? null;
    const covers = Array.isArray(cs?.covers) ? (cs?.covers as readonly number[]) : [0, 0];
    this.checksumCovers = [covers[0] as number, covers[1] as number];
    this.checksumKnown =
      this.checksumAlgorithm in CHECKSUMS && this.checksumOffset !== null;
  }

  blank(commandId: number): number[] {
    const buf = new Array<number>(this.length).fill(this.padding);
    buf[this.commandOffset] = commandId;
    return buf;
  }

  computeChecksum(data: ArrayLike<number>): number | null {
    return checksum(data, this.checksumAlgorithm, this.checksumCovers);
  }

  /** Fill in the checksum (when known) and return the finished packet. */
  seal(buf: number[]): Uint8Array {
    if (this.checksumKnown) {
      const value = this.computeChecksum(buf);
      if (value !== null) buf[this.checksumOffset as number] = value;
    }
    return Uint8Array.from(buf);
  }

  check(data: Uint8Array): void {
    if (data.length !== this.length) {
      throw new FramingError(`wrong length: ${data.length} bytes, expected ${this.length}`);
    }
    if (this.checksumKnown) {
      const expected = this.computeChecksum(data) as number;
      const actual = data[this.checksumOffset as number] as number;
      if (expected !== actual) {
        throw new FramingError(`bad checksum: got ${hex0x(actual)}, expected ${hex0x(expected)}`);
      }
    }
  }

  commandOf(data: Uint8Array): number {
    return data[this.commandOffset] as number;
  }

  override payloadLimit(): number {
    return this.payloadOffset + this.payloadLength;
  }

  override endOfPayload(): number {
    return this.payloadLimit();
  }
}

/** Joins chunks (notifications) into complete length-prefixed messages. */
export class Reassembler {
  /** A declared length above this is treated as garbage and resynced. */
  static readonly MAX_PAYLOAD = 4096;
  readonly maxPayload: number;
  private buf: number[] = [];
  /** Headers rejected for an absurd declared length. */
  dropped = 0;

  constructor(
    readonly framing: LengthPrefixedFraming,
    maxPayload?: number,
  ) {
    this.maxPayload = maxPayload ?? Reassembler.MAX_PAYLOAD;
  }

  reset(): void {
    this.buf = [];
  }

  get pending(): number {
    return this.buf.length;
  }

  /** Append a chunk; return every message that is now complete (bytes before a magic byte are
   *  dropped). */
  feed(chunk: ArrayLike<number>): Uint8Array[] {
    const fr = this.framing;
    for (let i = 0; i < chunk.length; i++) this.buf.push(chunk[i] as number);
    const out: Uint8Array[] = [];
    for (;;) {
      while (this.buf.length > 0 && this.buf[0] !== fr.magic) this.buf.shift();
      if (this.buf.length < fr.headerLength) break;
      const declared = fr.payloadLength(Uint8Array.from(this.buf));
      if (declared > this.maxPayload) {
        this.dropped++;
        this.buf.shift(); // resync on the next magic byte
        continue;
      }
      const total = fr.headerLength + declared;
      if (this.buf.length < total) break;
      out.push(Uint8Array.from(this.buf.slice(0, total)));
      this.buf = this.buf.slice(total);
    }
    return out;
  }
}

/** Variable-size messages split over several notifications. Layout from the spec: `header` (a
 *  list of fields), `header_length` bytes long, then the payload. Command field offsets count
 *  from the start of the payload. The command id is the magic byte; a `subcommand` offset
 *  counts from the start of the whole message. When the spec's checksum is `crc16-modbus` the
 *  named header field holds the CRC of the payload; a wrong value is never rejected on decode
 *  (`checkWarning` reports it). A check field whose algorithm the spec marks as unknown is
 *  written as zero. */
export class LengthPrefixedFraming extends Framing {
  readonly kind = "length-prefixed" as const;
  readonly magic: number;
  readonly header: readonly FieldSpec[];
  readonly lengthField: string;
  readonly headerLength: number;
  readonly checksumAlgorithm: string;
  readonly checksumField: string | undefined;
  readonly checksumKnown: boolean;
  private readonly hf: Map<string, FieldSpec>;

  constructor(name: string, spec: FramingSpec) {
    super(name, spec);
    this.magic = spec.magic as number;
    this.header = spec.header ?? [];
    this.lengthField = spec.length_field ?? "length";
    this.headerLength = spec.header_length ?? 0;
    this.hf = new Map(this.header.map((f) => [f.name, f]));
    const cs = spec.checksum;
    this.checksumAlgorithm = cs?.algorithm ?? "unknown";
    this.checksumField = cs?.field;
    this.checksumKnown =
      this.checksumAlgorithm in CHECKSUMS &&
      this.checksumField !== undefined &&
      this.hf.has(this.checksumField);
  }

  /** CRC (or other named checksum) of a payload, or null when not known. */
  private payloadChecksum(payload: ArrayLike<number>): number | null {
    return checksum(payload, this.checksumAlgorithm, [0, payload.length - 1]);
  }

  /** Describes a check field that differs from the payload's checksum; null when it matches or
   *  the spec has no known algorithm. */
  checkWarning(data: Uint8Array): string | null {
    if (!this.checksumKnown) return null;
    const f = this.field(this.checksumField as string);
    const got = Number(decodeScalar(f.type, f, data, f.offset, this.byteOrder));
    const want = this.payloadChecksum(data.subarray(this.headerLength));
    if (want === null || got === want) return null;
    const x = (n: number): string => `0x${n.toString(16).padStart(4, "0")}`;
    return `${this.checksumField}=${x(got)} differs from ${this.checksumAlgorithm} ${x(want)} of the payload (accepted)`;
  }

  private field(name: string): FieldSpec {
    const f = this.hf.get(name);
    if (!f) throw new CodecError(`framing ${this.name}: header has no field ${pyQuote(name)}`);
    return f;
  }

  private get magicOffset(): number {
    return this.hf.get("magic")?.offset ?? 0;
  }

  payloadLength(data: Uint8Array): number {
    const f = this.field(this.lengthField);
    return Number(decodeScalar(f.type, f, data, f.offset, this.byteOrder));
  }

  reassembler(maxPayload?: number): Reassembler {
    return new Reassembler(this, maxPayload);
  }

  blank(): number[] {
    return []; // the payload; `frame` adds the header
  }

  /** Header plus payload. */
  frame(commandId: number, dataId: number, payload: ArrayLike<number>): Uint8Array {
    const hdr = new Array<number>(this.headerLength).fill(0);
    const values: FieldValues = {
      magic: commandId,
      data_id: dataId,
      [this.lengthField]: payload.length,
    };
    if (this.checksumKnown) {
      const value = this.payloadChecksum(payload);
      if (value !== null) values[this.checksumField as string] = value;
    } else if (this.hf.has("check")) {
      values.check = 0; // algorithm unknown in the spec: written as zero
    }
    const used = this.header.filter((f) => f.name in values);
    encodeFieldsInto(used, values, hdr, this.byteOrder, 0, null);
    return Uint8Array.from([...hdr, ...Array.from(payload)]);
  }

  check(data: Uint8Array): void {
    if (data.length < this.headerLength) {
      throw new FramingError(
        `wrong length: ${data.length} bytes, header needs ${this.headerLength}`,
      );
    }
    if (data[this.magicOffset] !== this.magic) {
      throw new FramingError(`bad magic: ${hex0x(data[this.magicOffset] as number)}`);
    }
    const want = this.headerLength + this.payloadLength(data);
    if (data.length !== want) {
      throw new FramingError(`wrong length: ${data.length} bytes, header says ${want}`);
    }
  }

  commandOf(data: Uint8Array): number {
    return data[this.magicOffset] as number;
  }

  override body(data: Uint8Array): Uint8Array {
    return data.subarray(this.headerLength);
  }

  /** Header fields that are `confidence: unknown`: every message relies on them. */
  override unknownFields(): string[] {
    return this.header.filter((f) => f.confidence === "unknown").map((f) => `${this.name}.${f.name}`);
  }
}

export function makeFraming(name: string, spec: FramingSpec): Framing {
  if (spec.kind === "fixed") return new FixedFraming(name, spec);
  if (spec.kind === "length-prefixed") return new LengthPrefixedFraming(name, spec);
  throw new CodecError(`framing ${pyQuote(name)}: unknown kind ${pyQuote(String(spec.kind))}`);
}
