// What a packet-log row shows, and the capped list that holds the rows (newest first).

import type { Confidence } from "@moq1/sdk";
import type { PacketRecordData } from "@moq1/twin";

export const MAX_ROWS = 300;

export interface LogRow {
  /** Device-clock time of day. */
  time: string;
  /** "in", "out", "read" or "fault". */
  dir: string;
  /** First 8 characters of the characteristic UUID. */
  char: string;
  hex: string;
  /** Command name, or "" when the packet matched none. */
  command: string;
  kind: string;
  summary: string;
  note: string;
  /** Names the packet relied on that the spec marks `unknown`. */
  unknown: string[];
  /** Lowest confidence among the command's fields in the spec. */
  confidence: Confidence | null;
  /** The twin ignored the packet (the note starts with "ignored"). */
  ignored: boolean;
}

export function toRow(rec: PacketRecordData, confidenceOf: (command: string | null) => Confidence | null): LogRow {
  const note = rec.note ?? "";
  return {
    time: rec.ts.split("T")[1] ?? rec.ts,
    dir: rec.direction,
    char: rec.char_uuid.slice(0, 8),
    hex: rec.hex,
    command: rec.command ?? "",
    kind: rec.kind ?? "",
    summary: rec.summary,
    note,
    unknown: [...rec.unknown_fields],
    confidence: confidenceOf(rec.command),
    ignored: note.startsWith("ignored"),
  };
}

/** Newest first, at most `cap` rows: the oldest fall off the end. */
export class LogBuffer {
  rows: LogRow[] = [];
  /** Bumped on every change, so a renderer can tell if it has to draw again. */
  version = 0;

  constructor(readonly cap: number = MAX_ROWS) {}

  push(row: LogRow): void {
    this.rows.unshift(row);
    if (this.rows.length > this.cap) this.rows.length = this.cap;
    this.version += 1;
  }

  clear(): void {
    this.rows = [];
    this.version += 1;
  }
}
