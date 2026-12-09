import { describe, expect, it } from "vitest";
import { csvCell, historyJson, sleepCsv, sleepCsvOf, toCsv, workoutsCsv, workoutsCsvOf } from "../src/export";
import { workoutRecord } from "../src/records";
import type { StoredItem } from "../src/store";
import type { WorkoutSummary } from "../src/workout";

function summary(startedAt: number, overrides: Partial<WorkoutSummary> = {}): WorkoutSummary {
  return {
    startedAt,
    endedAt: startedAt + 60_000,
    durationMs: 60_000,
    activeMs: 60_000,
    avgHr: 100,
    maxHrSeen: 120,
    samples: 5,
    zoneMs: [0, 10_000, 20_000, 30_000, 0, 0],
    steps: null,
    gaps: [],
    maxHr: 190,
    ...overrides,
  };
}

describe("csvCell", () => {
  it("leaves plain values alone", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell(12)).toBe("12");
    expect(csvCell(0)).toBe("0");
    expect(csvCell(true)).toBe("true");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(Number.NaN)).toBe("");
  });

  it("quotes commas, quotes, and line breaks, doubling inner quotes", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("line1\r\nline2")).toBe('"line1\r\nline2"');
  });

  it("guards text that a spreadsheet would run as a formula", () => {
    expect(csvCell("=1+1")).toBe("'=1+1");
    expect(csvCell("+cmd")).toBe("'+cmd");
    expect(csvCell("-2+3")).toBe("'-2+3");
    expect(csvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(csvCell("\t=x")).toBe("'\t=x");
    expect(csvCell("\r=x")).toMatch(/^"'\r=x"$/);
  });

  it("guards first, then quotes when needed", () => {
    expect(csvCell('=HYPERLINK("http://x","y")')).toBe('"\'=HYPERLINK(""http://x"",""y"")"');
  });

  it("does not guard text that only contains the characters, nor numbers", () => {
    expect(csvCell("a=b")).toBe("a=b");
    expect(csvCell("x-y")).toBe("x-y");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell(-0.5)).toBe("-0.5");
  });
});

describe("toCsv", () => {
  it("writes a header and rows with CRLF line ends", () => {
    expect(toCsv(["a", "b"], [[1, "x,y"], [null, "z"]])).toBe('a,b\r\n1,"x,y"\r\n,z\r\n');
  });
});

describe("workouts and sleep CSV", () => {
  it("one row per workout, zones as seconds, oldest first", () => {
    const items: StoredItem[] = [
      { kind: "workout", id: "w2", summary: summary(Date.UTC(2026, 0, 2), { steps: 40 }) },
      { kind: "workout", id: "w1", summary: summary(Date.UTC(2026, 0, 1)) },
    ];
    const lines = workoutsCsvOf(items).split("\r\n");
    expect(lines[0]).toBe("started_at,ended_at,duration_s,active_s,avg_hr,max_hr_seen,samples,steps,zone0_s,zone1_s,zone2_s,zone3_s,zone4_s,zone5_s,link_drops,max_hr_setting");
    expect(lines[1]).toBe("2026-01-01T00:00:00.000Z,2026-01-01T00:01:00.000Z,60,60,100,120,5,,0,10,20,30,0,0,0,190");
    expect(lines[2]).toContain(",40,");
    expect(lines).toHaveLength(4); // header, two rows, trailing empty after the last CRLF
  });

  it("an empty list is just the header", () => {
    expect(workoutsCsv([]).split("\r\n")).toHaveLength(2);
    expect(sleepCsv([]).split("\r\n")).toHaveLength(2);
  });

  it("sleep: minutes per named stage, unnamed stages in other_min", () => {
    const item: StoredItem = {
      kind: "sleep",
      id: "sleep-2026-06-10",
      night: { daysAgo: 0, startMin: 1380, endMin: 420, stages: [{ stage: "deep", minutes: 90 }, { stage: "light", minutes: 200 }, { stage: 1, minutes: 30 }] },
      startAt: 0,
      endAt: 0,
      fetchedAt: new Date(2026, 5, 10, 12, 0).getTime(),
    };
    const [header, row] = sleepCsvOf([item]).split("\r\n");
    expect(header).toBe("date,start,end,total_min,light_min,deep_min,rem_min,awake_min,other_min");
    expect(row?.startsWith("2026-06-10,")).toBe(true);
    expect(row?.endsWith(",320,200,90,0,0,30")).toBe(true);
  });
});

describe("JSON export", () => {
  it("has a schema, an export time and both kinds with the webhook's record shapes", () => {
    const w = summary(Date.UTC(2026, 0, 1));
    const items: StoredItem[] = [
      { kind: "workout", id: "w1", summary: w },
      { kind: "sleep", id: "sleep-2026-06-10", night: { daysAgo: 0, startMin: 1380, endMin: 420, stages: [{ stage: "rem", minutes: 50 }] }, startAt: 0, endAt: 0, fetchedAt: new Date(2026, 5, 10, 12, 0).getTime() },
    ];
    const text = historyJson(items, new Date(Date.UTC(2026, 6, 1)));
    expect(text.endsWith("\n")).toBe(true);
    const doc = JSON.parse(text);
    expect(doc.schema).toBe("moq1.history.v1");
    expect(doc.exportedAt).toBe("2026-07-01T00:00:00.000Z");
    expect(doc.workouts).toEqual([workoutRecord(w)]);
    expect(doc.sleep).toHaveLength(1);
    expect(doc.sleep[0]).toMatchObject({ date: "2026-06-10", totalMinutes: 50, stages: [{ stage: "rem", minutes: 50 }] });
  });

  it("is valid JSON for an empty history", () => {
    expect(JSON.parse(historyJson([]))).toMatchObject({ workouts: [], sleep: [] });
  });
});
