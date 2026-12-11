// Hand-written. Types of the spec (platform.yaml / device.yaml merged, as JSON) and the
// results of the codec. No protocol constants live in the runtime: everything comes from a spec.

export type Confidence = "verified" | "community" | "vendor-doc" | "unknown";
export type ByteOrder = "little" | "big";

export type ScalarType = "u8" | "u16" | "u24" | "u32" | "i8" | "i16" | "i32" | "bcd" | "bool" | "enum" | "flags";
export type FieldType = ScalarType | "bytes" | "utf8" | "array" | "records";

export interface FieldSpec {
  readonly name: string;
  readonly offset: number;
  readonly type: FieldType;
  readonly unit?: string;
  readonly range?: readonly number[];
  readonly scale?: number;
  readonly const?: number;
  /** Enum values: byte (as text) to name. */
  readonly values?: Readonly<Record<string, string>>;
  /** Flag bits: bit number (as text) to name. */
  readonly bits?: Readonly<Record<string, string>>;
  readonly endian?: ByteOrder;
  readonly length?: number;
  readonly item?: ScalarType;
  readonly count?: number;
  readonly count_from?: string;
  readonly fields?: readonly FieldSpec[];
  readonly record_size?: number;
  readonly record_size_from?: string;
  readonly record_size_adjust?: number;
  readonly length_from?: string;
  readonly length_adjust?: number;
  readonly description?: string;
  readonly confidence?: Confidence;
  readonly source?: readonly string[];
}

export interface MatchSpec {
  readonly offset?: number;
  readonly equals?: number;
  readonly default?: boolean;
}

export interface PacketKindSpec {
  readonly kind: string;
  readonly match: MatchSpec;
  readonly fields: readonly FieldSpec[];
  readonly description?: string;
  readonly confidence?: Confidence;
}

export interface MultiPacketSpec {
  readonly mode: string;
  readonly index_field?: string;
  readonly count_field?: string;
  readonly end_condition?: string;
  readonly confidence?: Confidence;
}

export interface ResponseSpec {
  readonly none?: boolean;
  readonly stream?: boolean;
  readonly fields?: readonly FieldSpec[];
  readonly packets?: readonly PacketKindSpec[];
  readonly multi_packet?: MultiPacketSpec;
  readonly confidence?: Confidence;
}

export interface CommandSpec {
  readonly name: string;
  readonly id?: number;
  readonly subcommand?: { readonly offset: number; readonly value: number };
  readonly framing?: string;
  readonly transport?: "packet" | "gatt-read";
  readonly characteristic?: string;
  readonly summary?: string;
  readonly direction?: string;
  readonly request?: { readonly fields: readonly FieldSpec[] };
  readonly response?: ResponseSpec;
  readonly confidence?: Confidence;
  readonly edge_cases?: readonly { readonly when: string; readonly value?: number }[];
}

export interface ChecksumSpec {
  readonly algorithm: string;
  readonly offset?: number;
  /** Header field that holds the checksum (length-prefixed framing). */
  readonly field?: string;
  /** `[first, last]` byte range, or the string `payload` for a length-prefixed framing. */
  readonly covers?: readonly number[] | string;
}

export interface FramingSpec {
  readonly kind: "fixed" | "length-prefixed";
  readonly packet_length?: number;
  readonly command_offset?: number;
  readonly payload?: { readonly offset: number; readonly length: number };
  readonly padding?: number;
  readonly byte_order?: ByteOrder;
  readonly magic?: number;
  readonly header?: readonly FieldSpec[];
  readonly length_field?: string;
  readonly header_length?: number;
  readonly write?: string;
  readonly notify?: string;
  readonly checksum?: ChecksumSpec;
  /** The bit of the command byte a device may set on an answer (confidence in the spec). */
  readonly error_flag?: { readonly mask: number };
}

export interface CharacteristicSpec {
  readonly name: string;
  readonly uuid: string;
  readonly role: "write" | "notify" | "read";
}

export interface ServiceSpec {
  readonly name: string;
  readonly uuid: string;
  readonly characteristics: readonly CharacteristicSpec[];
}

/** A merged device spec or a platform spec. */
export interface Spec {
  readonly id: string;
  readonly name?: string;
  readonly default_framing: string;
  readonly framings: Readonly<Record<string, FramingSpec>>;
  readonly commands: readonly CommandSpec[];
  readonly notifications: readonly CommandSpec[];
  readonly gatt: { readonly services: readonly ServiceSpec[] };
  readonly features?: readonly string[];
}

/** Decoded or to-be-encoded field values, by field name. */
export type FieldValues = Record<string, unknown>;

export type Direction = "request" | "response";

export interface Decoded {
  readonly command: string;
  /** "request", "response", or the packet kind name of a multi-packet answer. */
  readonly kind: string;
  readonly fields: FieldValues;
  /** Things this packet relies on whose confidence is unknown in the spec. */
  readonly unknownFields: readonly string[];
  readonly warnings: readonly string[];
  readonly raw: Uint8Array;
}

/** A characteristic of the spec, looked up by name (service.characteristic) or UUID. */
export interface Characteristic {
  /** "service.characteristic", e.g. the write characteristic of the main command service. */
  readonly ref: string;
  readonly service: string;
  readonly serviceUuid: string;
  readonly name: string;
  readonly uuid: string;
  readonly role: "write" | "notify" | "read";
}

/** A packet or value cannot be encoded or decoded against the spec. */
export class CodecError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

/** Wrong length or bad checksum. */
export class FramingError extends CodecError {}

/** No command in the spec matches the command byte (and subcommand). */
export class UnknownCommand extends CodecError {}

/** Packets arrived out of order, were missing, or do not belong to the command. */
export class AssemblyError extends CodecError {}
