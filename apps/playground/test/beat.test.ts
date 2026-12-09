import { describe, expect, it } from "vitest";
import { beat, beatPeriod, ledBrightness } from "../src/views/beat.ts";

describe("beat", () => {
  it("stays within 0..1 for any phase, including negative and above 1", () => {
    for (let p = -2; p <= 3; p += 0.001) {
      const v = beat(p);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
  });
  it("starts dark and rises sharply to a peak of 1", () => {
    expect(beat(0)).toBeCloseTo(0, 10);
    let peak = 0;
    let at = 0;
    for (let p = 0; p < 1; p += 0.001) {
      if (beat(p) > peak) {
        peak = beat(p);
        at = p;
      }
    }
    expect(peak).toBeGreaterThan(0.99);
    expect(at).toBeLessThan(0.15);
  });
  it("decays to near zero by the end of the beat", () => {
    expect(beat(0.999)).toBeLessThan(0.02);
  });
  it("has a second, smaller bump", () => {
    expect(beat(0.34)).toBeGreaterThan(beat(0.25));
    expect(beat(0.34)).toBeLessThan(0.5);
  });
  it("is periodic", () => {
    expect(beat(1.3)).toBeCloseTo(beat(0.3), 6);
  });
});

describe("beatPeriod", () => {
  it("is 60 / bpm seconds", () => {
    expect(beatPeriod(60)).toBe(1);
    expect(beatPeriod(120)).toBe(0.5);
    expect(beatPeriod(72)).toBeCloseTo(60 / 72, 10);
  });
  it("keeps absurd rates in a drawable range", () => {
    expect(beatPeriod(0)).toBe(3);
    expect(beatPeriod(1000)).toBe(0.25);
  });
});

describe("ledBrightness", () => {
  it("peaks one beat attack after the start, per period", () => {
    const period = beatPeriod(60);
    expect(ledBrightness(0.08 * period, 60, false)).toBeGreaterThan(0.99);
    expect(ledBrightness(period + 0.08 * period, 60, false)).toBeGreaterThan(0.99);
  });
  it("reduced motion swells within a narrow band", () => {
    const vals: number[] = [];
    for (let t = 0; t < 1; t += 0.01) vals.push(ledBrightness(t, 60, true));
    expect(Math.min(...vals)).toBeGreaterThanOrEqual(0.5);
    expect(Math.max(...vals)).toBeLessThanOrEqual(0.75);
  });
});
