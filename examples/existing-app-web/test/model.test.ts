import { beforeEach, describe, expect, it, vi } from "vitest";
import { WorkoutSession } from "../src/band/session";
import { describe as describeBand } from "../src/band/panel";
import { addBandWorkout, addWorkout, workoutsOf, type BandData } from "../src/model";

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, v),
  };
}

const band: BandData = {
  avgBpm: 131,
  samples: 40,
  deviceId: "band-qc-01",
  source: "twin",
  confidence: "vendor-doc",
  unknownFields: ["realtime_start.response.error_code"],
};

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
});

describe("data model", () => {
  it("keeps old workouts without band data readable and unchanged", () => {
    localStorage.setItem(
      "myactivity.workouts",
      JSON.stringify([{ id: "old", user: "ana", kind: "walk", day: "2026-01-02", minutes: 30 }]),
    );
    expect(workoutsOf("ana")).toEqual([{ id: "old", user: "ana", kind: "walk", day: "2026-01-02", minutes: 30 }]);
  });

  it("a manual workout has no band field", () => {
    const w = addWorkout("ana", "run", "2026-02-03", 20);
    expect(w.band).toBeUndefined();
    expect("band" in (workoutsOf("ana")[0] ?? {})).toBe(false);
  });

  it("stores a band workout with its source and confidence next to the average", () => {
    addBandWorkout("ana", "run", "2026-02-03", 25, band);
    const [w] = workoutsOf("ana");
    expect(w).toMatchObject({ minutes: 25, kind: "run", band: { avgBpm: 131, source: "twin", deviceId: "band-qc-01" } });
    expect(w?.band?.unknownFields).toEqual(["realtime_start.response.error_code"]);
    expect(workoutsOf("bob")).toEqual([]);
  });

  it("can store a band workout that got no reading", () => {
    addBandWorkout("ana", "gym", "2026-02-03", 10, { ...band, avgBpm: null, samples: 0 });
    expect(workoutsOf("ana")[0]?.band?.avgBpm).toBeNull();
  });
});

describe("WorkoutSession", () => {
  const t0 = new Date("2026-03-01T10:00:00Z");
  const at = (min: number) => () => new Date(t0.getTime() + min * 60_000);

  it("averages readings and rounds", () => {
    const s = new WorkoutSession(t0, at(30));
    s.add(120, "a");
    s.add(131, "b");
    s.add(140, "c");
    expect(s.finish()).toEqual({ minutes: 30, avgBpm: 130, samples: 3 });
  });

  it("counts a repeated timestamp once", () => {
    const s = new WorkoutSession(t0, at(5));
    s.add(100, "a");
    s.add(100, "a");
    s.add(120, "b");
    expect(s.finish().avgBpm).toBe(110);
  });

  it("has no average when no reading arrived (for example the link was down)", () => {
    const s = new WorkoutSession(t0, at(12));
    expect(s.finish()).toEqual({ minutes: 12, avgBpm: null, samples: 0 });
  });

  it("ignores impossible values and records at least one minute", () => {
    const s = new WorkoutSession(t0, at(0));
    s.add(0, "a");
    s.add(-5, "b");
    s.add(300, "c");
    s.add(Number.NaN, "d");
    expect(s.finish()).toEqual({ minutes: 1, avgBpm: null, samples: 0 });
  });
});

describe("panel text", () => {
  const base = {
    link: "connected" as const,
    bpm: 72,
    bpmAt: "x",
    hrProblem: null,
    battery: 80,
    charging: false,
    source: "twin" as const,
    reconnects: 0,
  };
  it("says simulated and shows the numbers", () => {
    expect(describeBand(base)).toBe("heart rate: 72 bpm | battery: 80% (simulated)");
  });
  it("says so when the link dropped", () => {
    expect(describeBand({ ...base, link: "reconnecting", bpm: null })).toContain("dropped");
  });
  it("flags low battery and not worn", () => {
    expect(describeBand({ ...base, bpm: null, hrProblem: "not_worn", battery: 5 })).toBe(
      "heart rate: the band says it is not worn | battery: 5% - low (simulated)",
    );
  });
});
