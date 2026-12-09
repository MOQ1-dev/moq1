import { DEVICE_IDS, deviceSpec } from "@moq1/sdk";
import type { CommandSpec, Spec } from "@moq1/sdk";
import { describe, expect, it } from "vitest";
import { confidenceLookup, lowestConfidence } from "../src/confidence.ts";
import { LogBuffer, MAX_ROWS, toRow } from "../src/logrows.ts";

const cmd = (over: Partial<CommandSpec>): CommandSpec => ({ name: "x", ...over }) as CommandSpec;

describe("lowestConfidence", () => {
  it("is the lowest among request, response and packet-kind fields", () => {
    const c = cmd({
      request: { fields: [{ name: "a", offset: 0, type: "u8", confidence: "verified" }] },
      response: {
        fields: [{ name: "b", offset: 1, type: "u8", confidence: "vendor-doc" }],
        packets: [
          {
            kind: "data",
            match: { default: true },
            fields: [{ name: "c", offset: 2, type: "array", fields: [{ name: "d", offset: 0, type: "u8", confidence: "community" }] }],
          },
        ],
      },
    });
    expect(lowestConfidence(c)).toBe("community");
  });

  it("unknown beats everything, and a command with no field confidence uses its own", () => {
    const f = (confidence: "verified" | "unknown") => ({ name: "f", offset: 0, type: "u8" as const, confidence });
    expect(lowestConfidence(cmd({ request: { fields: [f("verified"), f("unknown")] } }))).toBe("unknown");
    expect(lowestConfidence(cmd({ confidence: "vendor-doc" }))).toBe("vendor-doc");
    expect(lowestConfidence(cmd({}))).toBeNull();
  });

  it("looks commands and notifications up by name", () => {
    const spec = {
      commands: [cmd({ name: "one", confidence: "community" })],
      notifications: [cmd({ name: "two", confidence: "verified" })],
    } as unknown as Spec;
    const of = confidenceLookup(spec);
    expect(of("one")).toBe("community");
    expect(of("two")).toBe("verified");
    expect(of("nope")).toBeNull();
    expect(of(null)).toBeNull();
  });

  it("every command of every device in the SDK gets a value or null, never throws", () => {
    for (const id of DEVICE_IDS) {
      const spec = deviceSpec(id);
      const of = confidenceLookup(spec);
      for (const c of [...spec.commands, ...spec.notifications]) {
        const v = of(c.name);
        expect(v === null || ["verified", "community", "vendor-doc", "unknown"].includes(v), `${id}.${c.name}`).toBe(true);
      }
    }
  });
});

describe("log rows", () => {
  const rec = {
    ts: "2026-12-09T10:11:12.345",
    direction: "in",
    char_uuid: "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
    hex: "03 00",
    command: "battery",
    kind: "request",
    summary: "battery request",
    unknown_fields: ["flag_x"],
    note: "ignored: bad checksum",
  };

  it("turns a record into a row with its tags", () => {
    const row = toRow(rec, (c) => (c === "battery" ? "vendor-doc" : null));
    expect(row).toMatchObject({
      time: "10:11:12.345",
      dir: "in",
      char: "6e400002",
      command: "battery",
      kind: "request",
      unknown: ["flag_x"],
      confidence: "vendor-doc",
      ignored: true,
    });
  });

  it("keeps a packet with no command", () => {
    const row = toRow({ ...rec, command: null, kind: null, note: null }, () => null);
    expect(row.command).toBe("");
    expect(row.confidence).toBeNull();
    expect(row.ignored).toBe(false);
  });

  it("is newest first and capped", () => {
    const buf = new LogBuffer();
    for (let i = 0; i < MAX_ROWS + 25; i++) buf.push(toRow({ ...rec, hex: String(i) }, () => null));
    expect(buf.rows).toHaveLength(MAX_ROWS);
    expect(buf.rows[0]?.hex).toBe(String(MAX_ROWS + 24));
    expect(buf.rows.at(-1)?.hex).toBe("25");
    const v = buf.version;
    buf.clear();
    expect(buf.rows).toHaveLength(0);
    expect(buf.version).toBeGreaterThan(v);
  });
});
