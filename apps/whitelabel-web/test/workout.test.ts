import { describe, expect, it } from "vitest";
import { Emitter } from "../src/emitter";
import type { LiveSample } from "../src/live";
import { LIVE_ERROR, MEASURE } from "../src/names";
import {
  MAX_SAMPLE_STEP_MS,
  WORKOUT_OWNER,
  WorkoutController,
  WorkoutRun,
  zoneOf,
  zoneRange,
  type WorkoutDeps,
  type WorkoutSummary,
} from "../src/workout";

describe("zones", () => {
  it("puts a heart rate in a zone by percentage of the maximum", () => {
    expect(zoneOf(90, 200)).toBe(0); // 45 %
    expect(zoneOf(100, 200)).toBe(1); // 50 %
    expect(zoneOf(119, 200)).toBe(1);
    expect(zoneOf(120, 200)).toBe(2);
    expect(zoneOf(140, 200)).toBe(3);
    expect(zoneOf(160, 200)).toBe(4);
    expect(zoneOf(180, 200)).toBe(5);
    expect(zoneOf(220, 200)).toBe(5);
  });
  it("classifies with the same rounded bounds it displays", () => {
    // 60 % of 187 is 112.2: the displayed lower bound is 112, so 112 is zone 2
    expect(zoneRange(2, 187)).toBe("112-130");
    expect(zoneOf(111, 187)).toBe(1);
    expect(zoneOf(112, 187)).toBe(2);
    expect(zoneOf(113, 187)).toBe(2);
    expect(zoneOf(130, 187)).toBe(2);
    expect(zoneOf(131, 187)).toBe(3);
  });
  it("describes the range of a zone", () => {
    expect(zoneRange(0, 200)).toBe("below 100");
    expect(zoneRange(1, 200)).toBe("100-119");
    expect(zoneRange(5, 200)).toBe("180-200");
  });
});

describe("WorkoutRun", () => {
  it("adds time to the zone of the previous reading", () => {
    const run = new WorkoutRun(0, 200);
    run.addReading(110, 1000); // zone 1
    run.addReading(150, 4000); // 3 s in zone 1, now zone 3
    run.addReading(150, 6000); // 2 s in zone 3
    const s = run.summary(7000);
    expect(s.zoneMs[1]).toBe(3000);
    expect(s.zoneMs[3]).toBe(2000);
    expect(s.avgHr).toBe(137);
    expect(s.maxHrSeen).toBe(150);
    expect(s.samples).toBe(3);
    expect(s.durationMs).toBe(7000);
  });

  it("does not join readings that are too far apart", () => {
    const run = new WorkoutRun(0, 200);
    run.addReading(150, 0);
    run.addReading(150, MAX_SAMPLE_STEP_MS + 1);
    expect(run.summary(20_000).zoneMs[3]).toBe(0);
  });

  it("leaves gaps out of the zone time and of the active time", () => {
    const run = new WorkoutRun(0, 200);
    run.addReading(150, 1000);
    run.link(false, 2000);
    expect(run.gapOpen()).toBe(true);
    run.link(true, 5000);
    expect(run.gapOpen()).toBe(false);
    run.addReading(150, 6000);
    const s = run.summary(10_000);
    expect(s.zoneMs[3]).toBe(0); // the only step crosses the gap
    expect(s.gaps).toEqual([{ from: 2000, to: 5000 }]);
    expect(s.activeMs).toBe(7000);
  });

  it("closes an open gap at the end of the workout", () => {
    const run = new WorkoutRun(0, 200);
    run.link(false, 4000);
    run.link(false, 4500); // a second drop while already down changes nothing
    const s = run.summary(9000);
    expect(s.gaps).toEqual([{ from: 4000, to: 9000 }]);
  });

  it("counts steps from the first activity report, or from the start value", () => {
    const fromReports = new WorkoutRun(0, 200);
    fromReports.addActivity(1000);
    fromReports.addActivity(1042);
    expect(fromReports.summary(1).steps).toBe(42);

    const fromStart = new WorkoutRun(0, 200, 500);
    fromStart.addActivity(520);
    expect(fromStart.summary(1).steps).toBe(20);

    expect(new WorkoutRun(0, 200).summary(1).steps).toBeNull();
  });

  it("has no average without readings", () => {
    const s = new WorkoutRun(0, 200).summary(1000);
    expect(s.avgHr).toBeNull();
    expect(s.maxHrSeen).toBeNull();
  });
});

// --- controller with a fake hub

function setup(linkUp = true) {
  let clock = 0;
  const hubEvents = new Emitter<{ reading: LiveSample; activity: { steps: number } }>();
  const sessionEvents = new Emitter<{ link: { up: boolean } }>();
  const calls: string[] = [];
  const saved: WorkoutSummary[] = [];
  const deps = {
    hub: {
      on: (event: "reading" | "activity", handler: (v: never) => void) => hubEvents.on(event, handler as never),
      acquire: async (m: string, owner: string, options?: { priority?: boolean }) => {
        calls.push(`acquire ${m} ${owner} ${options?.priority ? "priority" : ""}`.trim());
      },
      release: async (owner: string) => {
        calls.push(`release ${owner}`);
      },
      activity: () => undefined,
    },
    session: {
      on: (event: "link", handler: (v: never) => void) => sessionEvents.on(event, handler as never),
      isLinkUp: () => linkUp,
    },
    save: (s: WorkoutSummary) => saved.push(s),
    maxHr: 200,
    now: () => clock,
    tickMs: 1_000_000,
  } as unknown as WorkoutDeps;
  const controller = new WorkoutController(deps);
  const reading = (value: number, error: string | number = LIVE_ERROR.ok) => {
    hubEvents.emit("reading", { measurement: MEASURE.heartRate, value, error, at: clock });
  };
  return {
    controller,
    calls,
    saved,
    reading,
    advance: (ms: number) => (clock += ms),
    link: (up: boolean) => sessionEvents.emit("link", { up }),
  };
}

describe("WorkoutController", () => {
  it("takes the heart-rate measurement with priority and saves the summary on stop", async () => {
    const t = setup();
    await t.controller.start();
    expect(t.calls).toEqual([`acquire ${MEASURE.heartRate} ${WORKOUT_OWNER} priority`]);
    expect(t.controller.view().state).toBe("running");

    t.advance(1000);
    t.reading(150);
    t.advance(2000);
    t.reading(160);
    expect(t.controller.view().hr).toBe(160);
    expect(t.controller.view().zone).toBe(4);

    const summary = await t.controller.stop();
    expect(summary?.samples).toBe(2);
    expect(summary?.zoneMs[3]).toBe(2000);
    expect(t.saved).toHaveLength(1);
    expect(t.calls.at(-1)).toBe(`release ${WORKOUT_OWNER}`);
    expect(t.controller.view().state).toBe("finished");
    expect(t.controller.summary()).toBe(summary);

    t.controller.reset();
    expect(t.controller.view().state).toBe("idle");
  });

  it("warns when the band is not worn and clears it with the next good reading", async () => {
    const t = setup();
    await t.controller.start();
    t.reading(0, LIVE_ERROR.notWorn);
    expect(t.controller.view().warning).toMatch(/not worn/);
    t.advance(1000);
    t.reading(100);
    expect(t.controller.view().warning).toBeNull();
  });

  it("records a link drop as a gap and keeps running", async () => {
    const t = setup();
    await t.controller.start();
    t.advance(1000);
    t.link(false);
    expect(t.controller.view().gapOpen).toBe(true);
    t.advance(2000);
    t.link(true);
    expect(t.controller.view().gapOpen).toBe(false);
    expect(t.controller.view().state).toBe("running");
    const summary = await t.controller.stop();
    expect(summary?.gaps).toEqual([{ from: 1000, to: 3000 }]);
  });

  it("opens a gap at once when started while the link is down", async () => {
    const t = setup(false);
    await t.controller.start();
    expect(t.controller.view().gapOpen).toBe(true);
    t.advance(4000);
    t.link(true);
    expect(t.controller.view().gapOpen).toBe(false);
    t.advance(1000);
    const summary = await t.controller.stop();
    expect(summary?.gaps).toEqual([{ from: 0, to: 4000 }]);
    expect(summary?.activeMs).toBe(1000);
  });

  it("stop without a running workout does nothing", async () => {
    const t = setup();
    expect(await t.controller.stop()).toBeNull();
    expect(t.saved).toHaveLength(0);
    expect(t.calls).toEqual([]);
  });

  it("shows a warning when the measurement cannot be started", async () => {
    const t = setup();
    (t.controller as unknown as { deps: WorkoutDeps }).deps.hub.acquire = async () => {
      throw new Error("busy");
    };
    await t.controller.start();
    expect(t.controller.view().warning).toContain("busy");
    expect(t.controller.view().state).toBe("running");
  });
});
