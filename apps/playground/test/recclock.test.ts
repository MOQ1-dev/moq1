import { describe, expect, it } from "vitest";
import { clock, recordingClock, shownPosition } from "../src/recclock.ts";

describe("recording clock", () => {
  it("shows whole seconds as m:ss, rounded down", () => {
    expect(clock(0)).toBe("0:00");
    expect(clock(53.1)).toBe("0:53");
    expect(clock(53.99)).toBe("0:53");
    expect(clock(60)).toBe("1:00");
    expect(clock(1800)).toBe("30:00");
    expect(clock(-2)).toBe("0:00");
    expect(clock(Number.NaN)).toBe("0:00");
  });

  it("reads 'name m:ss/m:ss', the text both the live value and the status show", () => {
    expect(recordingClock({ name: "resting", position_s: 53.1, duration_s: 1800 })).toBe("resting 0:53/30:00");
    expect(recordingClock({ name: null, position_s: 5, duration_s: 65 })).toBe("0:05/1:05");
  });

  it("a looping recording shows its position inside the current pass, not the capped end", () => {
    const capped = { position_s: 1800, duration_s: 1800 }; // what the twin's snapshot reports after the end
    expect(shownPosition(capped, true, 1830)).toBe(30);
    expect(shownPosition(capped, true, 3600 + 12)).toBe(12);
    expect(shownPosition(capped, true, 5)).toBe(5);
  });

  it("without a loop, or without an elapsed time, the snapshot's position is shown", () => {
    const r = { position_s: 53.1, duration_s: 1800 };
    expect(shownPosition(r, false, 5000)).toBe(53.1);
    expect(shownPosition(r, true, null)).toBe(53.1);
    expect(shownPosition({ position_s: 0, duration_s: 0 }, true, 40)).toBe(0);
    expect(shownPosition(r, true, Number.NaN)).toBe(53.1);
  });
});
