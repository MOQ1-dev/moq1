// Hand-written. Generic spec interpreter: encode and decode packets for one merged spec.
// Mirrors twin/core/codec.py. Command ids, field offsets, consts, packet-kind matches, checksum
// rules and characteristic UUIDs all come from the spec object; none are defined here.

import { Assembler, reassemble, type Assembled } from "./assembler";
import { decodeFields, encodeFieldsInto } from "./fields";
import {
  FixedFraming,
  LengthPrefixedFraming,
  makeFraming,
  type Framing,
  type Reassembler,
} from "./framing";
import { hex0x, messageRepr, pyQuote } from "./bytes";
import {
  CodecError,
  UnknownCommand,
  type Characteristic,
  type CommandSpec,
  type Decoded,
  type Direction,
  type FieldSpec,
  type FieldValues,
  type MatchSpec,
  type PacketKindSpec,
  type Spec,
} from "./types";

interface Layout {
  fields: readonly FieldSpec[];
  kind: string;
  packet: PacketKindSpec | null;
}

export interface DecodeOptions {
  /** The characteristic the bytes arrived on or are written to: "service.name" or a UUID.
   *  Picks the framing and, unless `direction` is given, the direction (notify = response,
   *  write = request). */
  char?: string;
  /** Default: response (bytes from the device), or what `char` implies. */
  direction?: Direction;
  /** Framing name; default: the one `char` belongs to, else the spec's default framing. */
  framing?: string;
}

/** An answer with the error flag set on its command byte (see `Codec.errorAnswer`). */
export interface ErrorAnswer {
  /** The command id with the flag cleared. */
  readonly id: number;
  /** The command that id belongs to, when the spec has one. */
  readonly command: string | undefined;
  readonly raw: Uint8Array;
}

export class Codec {
  readonly framings: Readonly<Record<string, Framing>>;
  readonly commands: ReadonlyMap<string, CommandSpec>;
  readonly notifications: ReadonlyMap<string, CommandSpec>;
  readonly chars: ReadonlyMap<string, Characteristic>;
  readonly defaultFraming: string;
  private readonly byId = new Map<string, CommandSpec[]>();
  private readonly notificationById = new Map<string, CommandSpec[]>();

  constructor(readonly spec: Spec) {
    this.defaultFraming = spec.default_framing;
    const framings: Record<string, Framing> = {};
    for (const [name, f] of Object.entries(spec.framings)) framings[name] = makeFraming(name, f);
    this.framings = framings;
    this.commands = new Map(spec.commands.map((c) => [c.name, c]));
    this.notifications = new Map(spec.notifications.map((n) => [n.name, n]));
    const chars = new Map<string, Characteristic>();
    for (const svc of spec.gatt.services) {
      for (const ch of svc.characteristics) {
        const ref = `${svc.name}.${ch.name}`;
        chars.set(ref, {
          ref,
          service: svc.name,
          serviceUuid: svc.uuid.toLowerCase(),
          name: ch.name,
          uuid: ch.uuid.toLowerCase(),
          role: ch.role,
        });
      }
    }
    this.chars = chars;
    for (const c of this.commands.values()) {
      if ((c.transport ?? "packet") === "packet") push(this.byId, this.key(c), c);
    }
    for (const n of this.notifications.values()) push(this.notificationById, this.key(n), n);
  }

  // --- lookups

  private key(cmd: CommandSpec, framing?: string): string {
    return `${framing ?? this.framingName(cmd)}:${cmd.id}`;
  }

  private framingName(cmd: CommandSpec): string {
    return cmd.framing ?? this.defaultFraming;
  }

  framing(name: string): Framing {
    const fr = this.framings[name];
    if (!fr) throw new CodecError(`no framing ${JSON.stringify(name)} in the spec`);
    return fr;
  }

  framingOf(commandName: string): Framing {
    return this.framing(this.framingName(this.command(commandName)));
  }

  /** The spec of a command or notification by name. */
  command(name: string): CommandSpec {
    const found = this.commands.get(name) ?? this.notifications.get(name);
    if (!found) throw new CodecError(`no command or notification ${JSON.stringify(name)} in the spec`);
    return found;
  }

  /** A characteristic by "service.name" (e.g. the write characteristic of the main command
   *  service) or by UUID. Throws when the spec has none. */
  characteristic(refOrUuid: string): Characteristic {
    const found = this.findCharacteristic(refOrUuid);
    if (!found) throw new CodecError(`no characteristic ${JSON.stringify(refOrUuid)} in the spec`);
    return found;
  }

  findCharacteristic(refOrUuid: string): Characteristic | undefined {
    return this.chars.get(refOrUuid) ?? this.charByUuid(refOrUuid);
  }

  charByUuid(uuid: string): Characteristic | undefined {
    const lower = uuid.toLowerCase();
    for (const c of this.chars.values()) if (c.uuid === lower) return c;
    return undefined;
  }

  /** The characteristic a packet command is read from (gatt-read commands). */
  characteristicOf(commandName: string): Characteristic {
    const cmd = this.command(commandName);
    if (!cmd.characteristic) throw new CodecError(`${commandName} is not read from a characteristic`);
    return this.characteristic(cmd.characteristic);
  }

  /** The framing whose write characteristic is `refOrUuid`. */
  framingForWrite(refOrUuid: string): Framing | undefined {
    const ch = this.findCharacteristic(refOrUuid);
    if (!ch) return undefined;
    return Object.values(this.framings).find((f) => f.writeRef === ch.ref);
  }

  /** The framing whose notify characteristic is `refOrUuid`. */
  framingForNotify(refOrUuid: string): Framing | undefined {
    const ch = this.findCharacteristic(refOrUuid);
    if (!ch) return undefined;
    return Object.values(this.framings).find((f) => f.notifyRef === ch.ref);
  }

  /** The characteristic a framing's answers arrive on. */
  notifyCharacteristic(framing: Framing | string): Characteristic {
    const fr = typeof framing === "string" ? this.framing(framing) : framing;
    if (!fr.notifyRef) throw new CodecError(`framing ${JSON.stringify(fr.name)} has no notify characteristic`);
    return this.characteristic(fr.notifyRef);
  }

  /** The characteristic a framing's requests are written to. */
  writeCharacteristic(framing: Framing | string): Characteristic {
    const fr = typeof framing === "string" ? this.framing(framing) : framing;
    if (!fr.writeRef) throw new CodecError(`framing ${JSON.stringify(fr.name)} has no write characteristic`);
    return this.characteristic(fr.writeRef);
  }

  /** Field spec by name; `section` is request or response, `kind` a packet kind. */
  fieldSpec(command: string, section: Direction, name: string, kind?: string): FieldSpec {
    const { fields } = this.layout(this.command(command), section, kind);
    const found = fields.find((f) => f.name === name);
    if (!found) {
      throw new CodecError(`${command}.${section}${kind ? "." + kind : ""} has no field ${JSON.stringify(name)}`);
    }
    return found;
  }

  /** Byte value of an enum name, from the spec (for u8 fields that echo an enum). */
  enumCode(command: string, section: Direction, name: string, value: string, kind?: string): number {
    const f = this.fieldSpec(command, section, name, kind);
    for (const [byte, label] of Object.entries(f.values ?? {})) {
      if (label === value) return Number(byte);
    }
    throw new CodecError(`${command}.${name} has no enum value ${JSON.stringify(value)}`);
  }

  // --- layouts

  private layout(cmd: CommandSpec, section: Direction, kind?: string, data?: Uint8Array): Layout {
    if (section === "request") {
      return { fields: cmd.request?.fields ?? [], kind: "request", packet: null };
    }
    const block = cmd.response ?? {};
    if (block.none) throw new CodecError(`${cmd.name} has no answer packet`);
    const packets = block.packets;
    if (!packets || packets.length === 0) {
      return { fields: block.fields ?? [], kind: "response", packet: null };
    }
    if (kind !== undefined) {
      const p = packets.find((x) => x.kind === kind);
      if (!p) throw new CodecError(`${cmd.name}: no packet kind ${pyQuote(kind)}`);
      return { fields: p.fields, kind, packet: p };
    }
    if (!data) throw new CodecError(`${cmd.name}: a packet kind is needed`);
    let fallback: PacketKindSpec | null = null;
    for (const p of packets) {
      const m = p.match;
      if (m.default) fallback = p;
      else if (m.offset !== undefined && data.length > m.offset && data[m.offset] === m.equals) {
        return { fields: p.fields, kind: p.kind, packet: p };
      }
    }
    if (!fallback) throw new CodecError(`${cmd.name}: packet matches no kind`);
    return { fields: fallback.fields, kind: fallback.kind, packet: fallback };
  }

  /** Names of `confidence: unknown` things a packet of this layout relies on. */
  unknownFields(cmd: CommandSpec, section: Direction, kind?: string): string[] {
    const out: string[] = [];
    const name = cmd.name;
    if (cmd.confidence === "unknown") out.push(name);
    let fields: readonly FieldSpec[];
    let label: string;
    let packet: PacketKindSpec | null = null;
    if (section === "request") {
      fields = cmd.request?.fields ?? [];
      label = "request";
    } else {
      const block = cmd.response ?? {};
      if (block.none) {
        if (block.confidence === "unknown") out.push(`${name}.response`);
        return out;
      }
      if (block.packets && kind === undefined) return out;
      const layout = this.layout(cmd, "response", kind);
      fields = layout.fields;
      label = layout.kind;
      packet = layout.packet;
      if (packet === null && block.confidence === "unknown") out.push(`${name}.response`);
    }
    if (packet && packet.confidence === "unknown") out.push(`${name}.${label}`);
    for (const f of fields) if (f.confidence === "unknown") out.push(`${name}.${label}.${f.name}`);
    return out;
  }

  // --- encode

  private build(
    cmd: CommandSpec,
    fields: readonly FieldSpec[],
    values: FieldValues,
    match: MatchSpec | undefined,
  ): Uint8Array {
    const fr = this.framing(this.framingName(cmd));
    const sub = cmd.subcommand;
    const id = cmd.id as number;
    if (fr instanceof LengthPrefixedFraming) {
      const payload = fr.blank();
      encodeFieldsInto(fields, values, payload, fr.byteOrder, 0, null);
      return fr.frame(id, sub ? sub.value : 0, payload);
    }
    if (!(fr instanceof FixedFraming)) throw new CodecError(`framing ${fr.name}: cannot encode`);
    const buf = fr.blank(id);
    if (sub) buf[sub.offset] = sub.value;
    if (match && match.offset !== undefined) buf[match.offset] = match.equals as number;
    encodeFieldsInto(fields, values, buf, fr.byteOrder, 0, fr.payloadLimit());
    return fr.seal(buf);
  }

  /** Request bytes for a command: fills fixed values and the checksum. Fields left out are
   *  written as zero. */
  encodeRequest(name: string, values: FieldValues = {}): Uint8Array {
    const cmd = this.command(name);
    const { fields } = this.layout(cmd, "request");
    return this.build(cmd, fields, values, undefined);
  }

  /** What a device would send back (the twin side; also used to build test packets). */
  encodeResponse(name: string, values: FieldValues = {}, kind?: string): Uint8Array {
    const cmd = this.command(name);
    const { fields, packet } = this.layout(cmd, "response", kind);
    return this.build(cmd, fields, values, packet?.match);
  }

  // --- decode

  /** Decode a packet. Throws FramingError (length, checksum), UnknownCommand or CodecError. A
   *  const that differs from the spec is accepted and reported in `warnings`. */
  decode(data: ArrayLike<number>, opts: DecodeOptions = {}): Decoded {
    let direction: Direction = opts.direction ?? "response";
    let framingName = opts.framing ?? this.defaultFraming;
    if (opts.char !== undefined) {
      const ch = this.characteristic(opts.char);
      if (!opts.direction) direction = ch.role === "write" ? "request" : "response";
      if (!opts.framing) {
        const fr = ch.role === "write" ? this.framingForWrite(ch.ref) : this.framingForNotify(ch.ref);
        if (fr) framingName = fr.name;
      }
    }
    const bytes = Uint8Array.from(data);
    const fr = this.framing(framingName);
    fr.check(bytes);
    const cid = fr.commandOf(bytes);
    const cmd = this.find(fr.name, cid, bytes, direction);
    const { fields, kind } = this.layout(cmd, direction, undefined, bytes);
    const body = fr.body(bytes);
    const values = decodeFields(
      fields,
      body,
      fr.byteOrder,
      fr.endOfPayload(body),
      0,
      direction === "request" && fr.kind === "length-prefixed",
    );
    const warnings: string[] = [];
    if (fr instanceof LengthPrefixedFraming) {
      const note = fr.checkWarning(bytes);
      if (note) warnings.push(note);
    }
    for (const f of fields) {
      if (f.const !== undefined && f.name in values && values[f.name] !== f.const) {
        warnings.push(
          `${f.name}=${messageRepr(values[f.name])} differs from const ${messageRepr(f.const)} (accepted)`,
        );
      }
    }
    return {
      command: cmd.name,
      kind,
      fields: values,
      unknownFields: [
        ...fr.unknownFields(),
        ...this.unknownFields(cmd, direction, kind !== "response" && kind !== "request" ? kind : undefined),
      ],
      warnings,
      raw: bytes,
    };
  }

  /** Never throws. Tells whether a packet is an answer whose command byte carries the spec's error
   *  flag: returns the command id with the flag cleared and the name of that command (undefined
   *  when no command has the id). Returns null for any other packet, damaged ones included, and
   *  for a packet whose command byte is itself a command of the spec. `decode` does not read such
   *  a packet (it throws UnknownCommand); use this first. */
  errorAnswer(data: ArrayLike<number>, opts: Pick<DecodeOptions, "char" | "framing"> = {}): ErrorAnswer | null {
    try {
      let framingName = opts.framing ?? this.defaultFraming;
      if (opts.char !== undefined && !opts.framing) {
        const fr = this.framingForNotify(opts.char);
        if (fr) framingName = fr.name;
      }
      const fr = this.framing(framingName);
      if (!(fr instanceof FixedFraming) || fr.errorFlagMask === 0) return null;
      const bytes = Uint8Array.from(data);
      fr.check(bytes);
      const raw = fr.commandOf(bytes);
      if ((raw & fr.errorFlagMask) === 0) return null;
      if ((this.byId.get(`${fr.name}:${raw}`) ?? []).length > 0) return null;
      const id = raw & ~fr.errorFlagMask;
      const pool = [...(this.byId.get(`${fr.name}:${id}`) ?? []), ...(this.notificationById.get(`${fr.name}:${id}`) ?? [])];
      return { id, command: pool[0]?.name, raw: bytes };
    } catch {
      return null;
    }
  }

  /** Decode the bytes of a command read from a characteristic (transport gatt-read). */
  decodeRead(commandName: string, data: ArrayLike<number>): Decoded {
    const cmd = this.command(commandName);
    if (cmd.transport !== "gatt-read") throw new CodecError(`${commandName} is not a read command`);
    const bytes = Uint8Array.from(data);
    const fields = cmd.response?.fields ?? [];
    const values = decodeFields(fields, bytes, "little", bytes.length);
    return {
      command: cmd.name,
      kind: "response",
      fields: values,
      unknownFields: this.unknownFields(cmd, "response"),
      warnings: [],
      raw: bytes,
    };
  }

  private find(framing: string, cid: number, data: Uint8Array, direction: Direction): CommandSpec {
    const k = `${framing}:${cid}`;
    const pools = [this.byId.get(k) ?? []];
    if (direction !== "request") pools.push(this.notificationById.get(k) ?? []);
    for (const pool of pools) {
      const exact = pool.filter(
        (c) =>
          c.subcommand !== undefined &&
          data.length > c.subcommand.offset &&
          data[c.subcommand.offset] === c.subcommand.value,
      );
      const plain = pool.filter((c) => !c.subcommand);
      const pick = exact[0] ?? plain[0];
      if (pick) return pick;
    }
    throw new UnknownCommand(`unknown command byte ${hex0x(cid)}`);
  }

  // --- multi-packet

  /** Assembler for a multi-packet answer of one command. */
  assembler(command: string, framing?: string): Assembler {
    return new Assembler(this, command, framing);
  }

  /** The reassembler for a length-prefixed framing (the only one when `framing` is omitted). */
  reassembler(framing?: string, maxPayload?: number): Reassembler {
    let fr: Framing | undefined;
    if (framing !== undefined) fr = this.framing(framing);
    else {
      const all = Object.values(this.framings).filter((f) => f.kind === "length-prefixed");
      if (all.length !== 1) throw new CodecError("name the length-prefixed framing to reassemble");
      fr = all[0];
    }
    if (!(fr instanceof LengthPrefixedFraming)) {
      throw new CodecError(`framing ${fr?.name} is not length-prefixed`);
    }
    return fr.reassembler(maxPayload);
  }

  /** Join complete chunks into messages; throws AssemblyError if bytes are left over. */
  reassemble(chunks: readonly ArrayLike<number>[], framing?: string): Uint8Array[] {
    return reassemble(this, chunks, framing);
  }

  /** Feed a whole multi-packet answer and return it assembled. */
  assemble(command: string, packets: readonly ArrayLike<number>[], framing?: string): Assembled {
    const asm = this.assembler(command, framing);
    for (const p of packets) asm.feed(p);
    return asm.result();
  }
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Create a codec for one merged spec (a device spec from the generated registry, or any spec
 *  object of the same shape). */
export function createCodec(spec: Spec): Codec {
  return new Codec(spec);
}
