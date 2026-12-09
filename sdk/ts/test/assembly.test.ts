// Multi-packet answers: header, indexed packets, no-data, out-of-order and incomplete answers.

import { describe, expect, it } from "vitest";
import { deviceSpec } from "../src/registry";
import { createCodec } from "../src/runtime/codec";
import { AssemblyError } from "../src/runtime/types";

const codec = createCodec(deviceSpec("band-qc-01"));

function stepSlot(index: number, count: number, steps: number): Uint8Array {
  return codec.encodeResponse(
    "steps_history",
    { year: 26, month: 12, day: 8, slot: 4 + index, packet_index: index, packet_count: count, calories: 0, steps, distance: 5 },
    "slot",
  );
}

const stepsHeader = (count: number) =>
  codec.encodeResponse("steps_history", { packet_count: count, calorie_scale_flag: false }, "header");

describe("steps_history (header, then indexed slot packets)", () => {
  it("assembles a complete answer", () => {
    const asm = codec.assembler("steps_history");
    expect(asm.feed(stepsHeader(2))).toBe(false);
    expect(asm.feed(stepSlot(0, 2, 10))).toBe(false);
    expect(asm.feed(stepSlot(1, 2, 20))).toBe(true);
    const out = asm.result();
    expect(out.noData).toBe(false);
    expect(out.packets.map((p) => p.kind)).toEqual(["header", "slot", "slot"]);
    expect(out.byKind.slot?.map((s) => s.steps)).toEqual([10, 20]);
    expect(out.merged.packet_count).toBe(2);
  });

  it("works through the codec helper", () => {
    const out = codec.assemble("steps_history", [stepsHeader(1), stepSlot(0, 1, 7)]);
    expect(out.byKind.slot).toHaveLength(1);
  });

  it("treats a no_data packet as a complete, empty answer", () => {
    const empty = codec.encodeResponse("steps_history", {}, "no_data");
    const asm = codec.assembler("steps_history");
    expect(asm.feed(empty)).toBe(true);
    expect(asm.result().noData).toBe(true);
    expect(() => asm.feed(empty)).toThrow(/after the end/);
  });

  it("rejects packets out of order", () => {
    const asm = codec.assembler("steps_history");
    asm.feed(stepsHeader(3));
    asm.feed(stepSlot(0, 3, 1));
    expect(() => asm.feed(stepSlot(2, 3, 1))).toThrow(/out of order/);
  });

  it("rejects an answer that does not start with its header", () => {
    const asm = codec.assembler("steps_history");
    expect(() => asm.feed(stepSlot(0, 2, 1))).toThrow(/missing header/);
  });

  it("reports an incomplete answer", () => {
    const asm = codec.assembler("steps_history");
    asm.feed(stepsHeader(3));
    asm.feed(stepSlot(0, 3, 1));
    expect(() => asm.result()).toThrow(AssemblyError);
    expect(() => asm.result()).toThrow(/incomplete/);
  });

  it("rejects a packet of another command", () => {
    const asm = codec.assembler("steps_history");
    const other = codec.encodeResponse("battery", { level: 50, charging: false });
    expect(() => asm.feed(other)).toThrow(/expected steps_history/);
  });

  it("refuses a command without a multi-packet answer", () => {
    expect(() => codec.assembler("battery")).toThrow(/multi-packet/);
  });
});

describe("heart_rate_history (the count includes the header)", () => {
  it("assembles header, first_values and values, concatenating the arrays", () => {
    const header = codec.encodeResponse(
      "heart_rate_history",
      { packet_count: 3, interval: 5 },
      "header",
    );
    const first = codec.encodeResponse(
      "heart_rate_history",
      { packet_index: 1, timestamp: 1000, values: [60, 61, 62, 63, 64, 65, 66, 67, 68] },
      "first_values",
    );
    const next = codec.encodeResponse(
      "heart_rate_history",
      { packet_index: 2, values: [70, 71, 72, 73, 74, 75, 76, 77, 78, 79, 80, 81, 82] },
      "values",
    );
    const out = codec.assemble("heart_rate_history", [header, first, next]);
    expect((out.merged.values as number[]).length).toBe(22);
    expect((out.merged.values as number[])[9]).toBe(70);
  });
});

describe("hrv_history (no count field: a fixed end index named by the spec)", () => {
  it("is not complete before the packet the spec names as the end", () => {
    const header = codec.encodeResponse("hrv_history", { total_size: 5, interval: 30 }, "header");
    const asm = codec.assembler("hrv_history");
    expect(asm.feed(header)).toBe(false);
  });
});
