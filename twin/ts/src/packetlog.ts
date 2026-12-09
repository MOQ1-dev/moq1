// Packet log: every packet the twin receives or sends, with a decoded summary.
// Port of twin/core/packetlog.py. A record keeps the Python field names (snake_case) because it
// is also what the log events carry.

export interface PacketRecordData {
  /** Device-clock time, ISO 8601 without a zone. */
  ts: string;
  /** "in" (app to device), "out" (device to app), "read" (GATT read) or "fault". */
  direction: string;
  char_uuid: string;
  hex: string;
  command: string | null;
  kind: string | null;
  summary: string;
  /** Things marked `confidence: unknown` in the spec that this packet relied on. */
  unknown_fields: string[];
  /** Why a packet was ignored, spec edge cases used, warnings. */
  note: string | null;
}

export class PacketRecord implements PacketRecordData {
  command: string | null = null;
  kind: string | null = null;
  summary = "";
  unknown_fields: string[] = [];
  note: string | null = null;

  constructor(
    public ts: string,
    public direction: string,
    public char_uuid: string,
    public hex: string,
  ) {}

  toDict(): PacketRecordData {
    return {
      ts: this.ts,
      direction: this.direction,
      char_uuid: this.char_uuid,
      hex: this.hex,
      command: this.command,
      kind: this.kind,
      summary: this.summary,
      unknown_fields: [...this.unknown_fields],
      note: this.note,
    };
  }

  addUnknown(name: string): void {
    if (!this.unknown_fields.includes(name)) this.unknown_fields.push(name);
  }
}

export class PacketLog {
  private items: PacketRecord[] = [];
  /** Records ever added (the log drops the oldest beyond `maxlen`). */
  total = 0;

  constructor(readonly maxlen = 5000) {}

  add(record: PacketRecord): PacketRecord {
    this.items.push(record);
    if (this.items.length > this.maxlen) this.items.shift();
    this.total += 1;
    return record;
  }

  /** Records added after the first `seen` ever added (those still in the log). */
  since(seen: number): PacketRecord[] {
    const fresh = this.total - seen;
    return fresh > 0 ? this.items.slice(-fresh) : [];
  }

  get records(): PacketRecord[] {
    return [...this.items];
  }

  get length(): number {
    return this.items.length;
  }

  [Symbol.iterator](): Iterator<PacketRecord> {
    return this.records[Symbol.iterator]();
  }

  tail(n = 20): PacketRecord[] {
    return this.records.slice(-n);
  }

  toDicts(): PacketRecordData[] {
    return this.items.map((r) => r.toDict());
  }

  clear(): void {
    this.items = [];
  }
}
