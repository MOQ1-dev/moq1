import { describe, expect, it } from "vitest";
import { clockOf, confidenceNote, formatDuration, formatMinutes, unknownFieldsNote } from "../src/format";
import type { CapabilityView } from "../src/device";

const cap = (confidence: string) => ({ available: true, confidence }) as unknown as CapabilityView;

describe("formatDuration", () => {
  it("formats minutes and seconds", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65_000)).toBe("1:05");
    expect(formatDuration(599_600)).toBe("10:00");
  });
  it("adds hours", () => {
    expect(formatDuration(3_725_000)).toBe("1:02:05");
  });
  it("never shows a negative time", () => {
    expect(formatDuration(-5000)).toBe("0:00");
  });
});

describe("clockOf and formatMinutes", () => {
  it("formats minutes after midnight", () => {
    expect(clockOf(23 * 60)).toBe("23:00");
    expect(clockOf(7 * 60 + 5)).toBe("07:05");
  });
  it("wraps past a day and below zero", () => {
    expect(clockOf(1440 + 30)).toBe("00:30");
    expect(clockOf(-30)).toBe("23:30");
  });
  it("formats a length of time", () => {
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(95)).toBe("1 h 35 min");
    expect(formatMinutes(-3)).toBe("0 min");
  });
});

describe("confidenceNote", () => {
  it("is empty when everything is verified", () => {
    expect(confidenceNote([["heart rate", cap("verified")]])).toBe("");
  });
  it("lists what is below verified and skips missing capabilities", () => {
    const note = confidenceNote([
      ["heart rate", cap("community")],
      ["steps", undefined],
      ["sleep", cap("unknown")],
    ]);
    expect(note).toContain("heart rate community");
    expect(note).toContain("sleep unknown");
    expect(note).not.toContain("steps");
  });
});

describe("unknownFieldsNote", () => {
  const withFields = (fields: string[], available = true) => ({ available, confidence: "vendor-doc", unknownFields: fields }) as unknown as CapabilityView;
  it("names the unknown fields of the capabilities, once each and sorted", () => {
    const note = unknownFieldsNote([
      withFields(["realtime_start.response.error_code"]),
      withFields(["realtime_start.response.error_code", "device_report.live_activity.calories"]),
      undefined,
    ]);
    expect(note).toContain("device_report.live_activity.calories, realtime_start.response.error_code");
    expect(note.match(/error_code/g)).toHaveLength(1);
  });
  it("is empty when no field is unknown, and skips a capability that is not available", () => {
    expect(unknownFieldsNote([withFields([]), undefined])).toBe("");
    expect(unknownFieldsNote([withFields(["a.b"], false)])).toBe("");
    expect(unknownFieldsNote([cap("unknown")])).toBe("");
  });
});
