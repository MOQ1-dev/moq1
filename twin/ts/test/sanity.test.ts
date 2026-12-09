// The parity test passes only if the vectors carry something to compare and the replay can fail.
// These checks keep it honest.

import { describe, expect, it } from "vitest";
import { loadRecordings, loadVector, replay, resolve, same, vectorDevices, vectorFiles } from "./replay";

describe("the vectors carry real content", () => {
  it("history vectors hold answers, logs and the unknown-field marks", () => {
    const v = loadVector("band-qc-01", "history-morning-seed0.json");
    const packets = v.expected.reduce((n, e) => n + (e.out?.length ?? 0), 0);
    expect(packets).toBeGreaterThan(150);
    expect(v.log.length).toBeGreaterThan(150);
    expect(v.log.some((r) => (r[7] as string[]).length > 0)).toBe(true);
  });

  it("every scenario kind shows its signature", () => {
    for (const device of vectorDevices()) {
      const all = vectorFiles(device).map((f) => loadVector(device, f));
      const has = (pred: (e: ReturnType<typeof resolve>) => boolean): boolean =>
        all.some((v) => v.expected.some((e) => pred(resolve(v, e))));
      expect(has((e) => typeof e.error === "string" && e.error.startsWith("HostError"))).toBe(true);
      expect(has((e) => (e.ev as unknown[] | undefined)?.some((x) => (x as unknown[])[0] === "fault") ?? false)).toBe(true);
      expect(has((e) => e.snapshot !== undefined)).toBe(true);
      expect(all.some((v) => v.log.some((r) => r[1] === "fault"))).toBe(true);
      expect(all.some((v) => v.log.some((r) => typeof r[8] === "string" && r[8].startsWith("ignored:")))).toBe(true);
    }
  });
});

describe("the replay can fail", () => {
  it("another seed gives other answers", () => {
    const v = loadVector("band-qc-01", "history-morning-seed0.json");
    const recordings = loadRecordings(v.device, v.recordings);
    const same0 = replay(v, recordings);
    const other = replay({ ...v, seed: v.seed + 1 }, recordings);
    const expected = v.expected.map((e) => resolve(v, e));
    expect(same0.steps.every((s, i) => same(s, expected[i]))).toBe(true);
    expect(other.steps.some((s, i) => !same(s, expected[i]))).toBe(true);
  });

  it("another start day gives other answers", () => {
    const v = loadVector("ring-qc-01", "history-morning-seed0.json");
    const recordings = loadRecordings(v.device, v.recordings);
    const other = replay({ ...v, base: "2026-03-15T10:37:21" }, recordings);
    const expected = v.expected.map((e) => resolve(v, e));
    expect(other.steps.some((s, i) => !same(s, expected[i]))).toBe(true);
  });

  it("another start time gives other timestamps in the log", () => {
    const v = loadVector("ring-qc-01", "history-morning-seed0.json");
    const recordings = loadRecordings(v.device, v.recordings);
    const other = replay({ ...v, base: "2026-03-14T10:37:22" }, recordings);
    expect(other.log[0]?.[0]).not.toBe(v.log[0]?.[0]);
  });
});
