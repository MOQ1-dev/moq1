import type { Assembled, Decoded, DeviceId } from "@moq1/sdk";
import { DEVICE_IDS, MEASURE_KEYS, measuresFor } from "@moq1/sdk";
import { describe, expect, it } from "vitest";
import { AppError } from "../src/errors";
import type { Session } from "../src/session";
import { groupMeasures, hiddenKeys } from "../src/today/measures";
import { dateOf, dayStartOf, hrOf, hrvOf, spo2Of, stepsOf, temperatureOf, TodayData, WEEK } from "../src/today/model";

const assembled = (over: Partial<Assembled>): Assembled => ({ command: "x", noData: false, packets: [], byKind: {}, merged: {}, ...over }) as Assembled;
const decoded = (command: string, fields: Record<string, unknown>): Decoded => ({ command, kind: undefined, fields, unknownFields: [] }) as unknown as Decoded;

describe("what the logs mean", () => {
  it("steps: sums the slots and counts the busy 15-minute ones as exercise", () => {
    const day = stepsOf(
      assembled({
        byKind: {
          header: [{ packet_count: 3 }],
          slot: [
            { steps: 100, distance: 70, calories: 5 },
            { steps: 1000, distance: 800, calories: 40 },
            { steps: 2300, distance: 1900, calories: 90 },
          ],
        },
      }),
    );
    expect(day).toEqual({ steps: 3400, distanceM: 2770, calories: 135, activeSlots: 2 });
  });

  it("steps: no data, or no slot, is no day", () => {
    expect(stepsOf(assembled({ noData: true }))).toBeNull();
    expect(stepsOf(assembled({ byKind: { header: [{}] } }))).toBeNull();
  });

  it("heart rate: the merged values and the interval of the header, 5 minutes when it is missing", () => {
    expect(hrOf(assembled({ merged: { values: [60, 0, 62] }, byKind: { header: [{ interval: 10 }] } }))).toEqual({ values: [60, 0, 62], intervalMin: 10 });
    expect(hrOf(assembled({ merged: { values: [60] } }))?.intervalMin).toBe(5);
    expect(hrOf(assembled({ noData: true }))).toBeNull();
    expect(hrOf(assembled({ merged: { values: [] } }))).toBeNull();
  });

  it("hrv: the merged values", () => {
    expect(hrvOf(assembled({ merged: { values: [30, 40] } }))).toEqual([30, 40]);
    expect(hrvOf(assembled({ noData: true }))).toBeNull();
  });

  it("spo2: every positive value of the day, minimum and maximum together; 0 and above 100 are no reading", () => {
    const days = spo2Of(
      decoded("spo2_history", {
        blocks: [
          { days_ago: 1, hours: [{ min: 95, max: 98 }, { min: 0, max: 0 }, { min: 96, max: 255 }] },
          { days_ago: 0, hours: [] },
        ],
      }),
    );
    expect(days.get(1)?.values).toEqual([95, 98, 96]);
    expect(days.get(0)?.values).toEqual([]);
  });

  it("temperature: raw 0 to 128 is raw / 10 + 32, above 128 is that many empty slots less 128 (the spec's reading, unverified)", () => {
    const day = temperatureOf(decoded("temperature_history", { samples: Uint8Array.from([130, 14, 15, 128]), interval: 30 }));
    expect(day?.intervalMin).toBe(30);
    expect(day?.values).toEqual([null, null, 33.4, 33.5, 44.8].map((v) => (v === null ? null : expect.closeTo(v, 5))));
  });

  it("temperature: only empty slots is no day, and a missing interval is 30 minutes", () => {
    expect(temperatureOf(decoded("temperature_history", { samples: Uint8Array.from([144]) }))).toBeNull();
    expect(temperatureOf(decoded("temperature_history", { samples: Uint8Array.from([20]) }))?.intervalMin).toBe(30);
  });

  it("heart_rate_history asks for the day's local midnight written as if it were UTC", () => {
    const now = new Date(2026, 11, 12, 15, 30); // 12 december 2026, local time
    expect(dayStartOf(now, 0)).toBe(Date.UTC(2026, 11, 12) / 1000);
    expect(dayStartOf(now, 3)).toBe(Date.UTC(2026, 11, 9) / 1000);
    expect(dateOf(now, 0)).toBe("2026-12-12");
    expect(dateOf(now, 12)).toBe("2026-11-30");
  });
});

/** A session that answers by command name; `fail` makes a command throw. */
function fakeSession(opts: { fail?: Record<string, Error>; gate?: Promise<void> } = {}) {
  const sent: string[] = [];
  const session = {
    async requestAssembled(name: string, values: Record<string, unknown>) {
      sent.push(`${name}:${JSON.stringify(values)}`);
      await opts.gate;
      const err = opts.fail?.[name];
      if (err) throw err;
      if (name === "steps_history") return assembled({ byKind: { slot: [{ steps: 1200, distance: 900, calories: 50 }] } });
      if (name === "heart_rate_history") return assembled({ merged: { values: [60, 58, 56, 70] }, byKind: { header: [{ interval: 5 }] } });
      return assembled({ merged: { values: [40, 42] } });
    },
    async request(name: string) {
      sent.push(name);
      await opts.gate;
      const err = opts.fail?.[name];
      if (err) throw err;
      if (name === "sleep_history") return decoded(name, { days: [{ days_ago: 1, sleep_start: 1380, sleep_end: 420, stages: [{ stage: "deep", minutes: 90 }, { stage: "light", minutes: 300 }, { stage: "awake", minutes: 20 }] }] });
      if (name === "spo2_history") return decoded(name, { blocks: [{ days_ago: 0, hours: [{ min: 96, max: 98 }] }] });
      return decoded(name, { samples: Uint8Array.from([10]), interval: 30 });
    },
  };
  return { session: session as unknown as Session, sent };
}

const NOW = new Date(2026, 11, 12, 9, 0);

describe("reading the last days", () => {
  it("reads each source one command at a time, newest day first, and keeps what it read", async () => {
    const { session, sent } = fakeSession();
    const data = new TodayData();
    await data.read(session, ["steps", "heart", "sleep", "spo2"], NOW);
    expect(sent.filter((s) => s.startsWith("steps_history"))).toEqual(Array.from({ length: WEEK }, (_, d) => `steps_history:{"day_offset":${d}}`));
    expect(sent.filter((s) => s.startsWith("heart_rate_history"))[0]).toBe(`heart_rate_history:{"day_start":${dayStartOf(NOW, 0)}}`);
    expect(data.status.steps.state).toBe("ready");
    expect(data.stepsWeek()).toEqual(new Array(WEEK).fill(1200));
    expect(data.asleepMinutes(1)).toBe(390);
    expect(data.asleepMinutes(0)).toBeNull();
    expect(data.scoreDaysAgo()).toBe(1); // the latest night, not today
    expect(data.restingHrOf(0)).toBeCloseTo(58, 5);
    expect(data.spo2Mean(0)).toBe(97);
    expect(data.status.hrv.state).toBe("idle"); // not asked
  });

  it("builds one day input per day, oldest first, for the scores", async () => {
    const { session } = fakeSession();
    const data = new TodayData();
    await data.read(session, ["heart", "hrv", "sleep"], NOW);
    const days = data.dayInputs();
    expect(days).toHaveLength(WEEK);
    expect(days[WEEK - 1]?.date).toBe("2026-12-12");
    expect(days[0]?.date).toBe("2026-12-06");
    expect(days[WEEK - 2]?.sleep).toEqual({ deep_min: 90, light_min: 300, rem_min: 0, awake_min: 20 });
    expect(days[WEEK - 1]?.sleep).toBeNull();
    expect(days[WEEK - 1]?.night_hrv).toBe(41);
  });

  it("a failed command ends that source with its error and the others carry on; nothing is thrown", async () => {
    const { session, sent } = fakeSession({ fail: { sleep_history: new AppError("err.noAnswer", { command: "sleep_history", ms: 8000 }), heart_rate_history: new Error("boom") } });
    const data = new TodayData();
    await expect(data.read(session, ["heart", "sleep", "spo2"], NOW)).resolves.toBeUndefined();
    expect(data.status.heart).toEqual({ state: "error", error: "boom" });
    expect(data.status.sleep.state).toBe("error");
    expect(typeof data.status.sleep.error).toBe("object"); // a message the screen words in its language
    expect(data.status.spo2.state).toBe("ready");
    expect(sent.filter((s) => s.startsWith("heart_rate_history"))).toHaveLength(1); // the failed source stops at once
  });

  it("an empty log is `empty`, not an error", async () => {
    const session = {
      requestAssembled: async () => assembled({ noData: true }),
      request: async (name: string) => decoded(name, { blocks: [] }),
    } as unknown as Session;
    const data = new TodayData();
    await data.read(session, ["steps", "spo2"], NOW);
    expect(data.status.steps.state).toBe("empty");
    expect(data.status.spo2.state).toBe("empty");
  });

  it("cancelling stops the reading and leaves the rest to be read later; reading again carries on", async () => {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => (open = resolve));
    const { session, sent } = fakeSession({ gate });
    const data = new TodayData();
    const reading = data.read(session, ["steps", "sleep"], NOW);
    expect(data.status.steps.state).toBe("loading");
    data.cancel();
    expect(data.status.steps.state).toBe("idle");
    open();
    await reading;
    expect(sent.filter((s) => s.startsWith("steps_history"))).toHaveLength(1); // the one in flight; no more asked
    expect(data.status.sleep.state).toBe("idle");
    await data.read(session, ["steps", "sleep"], NOW);
    expect(data.status.steps.state).toBe("ready");
    expect(data.status.sleep.state).toBe("ready");
  });

  it("a source already read is not read again; reset forgets everything", async () => {
    const { session, sent } = fakeSession();
    const data = new TodayData();
    await data.read(session, ["sleep"], NOW);
    await data.read(session, ["sleep"], NOW);
    expect(sent.filter((s) => s === "sleep_history")).toHaveLength(1);
    expect(data.pending(["sleep"])).toBe(false);
    data.reset();
    expect(data.pending(["sleep"])).toBe(true);
    expect(data.nights).toEqual([]);
  });

  it("tells its listeners as each source settles", async () => {
    const { session } = fakeSession();
    const data = new TodayData();
    let calls = 0;
    data.onChange(() => (calls += 1));
    await data.read(session, ["sleep", "spo2"], NOW);
    expect(calls).toBe(4); // loading and done, twice
  });
});

describe("what this device measures", () => {
  // two devices of the registry: one with a temperature measure and one without (found, not named)
  const hasTemperature = (id: DeviceId) => measuresFor(id).some((m) => m.key === "temperature");
  const ringId = DEVICE_IDS.find(hasTemperature) as DeviceId;
  const bandId = DEVICE_IDS.find((id) => !hasTemperature(id)) as DeviceId;
  const band = measuresFor(bandId);

  it("groups the measures of the band by how far they are verified, and lists what it lacks", () => {
    const groups = groupMeasures(band, undefined, { medical: false });
    expect(groups.verified.every((m) => m.verified)).toBe(true);
    expect(groups.unverified.every((m) => !m.verified)).toBe(true);
    const present = [...groups.verified, ...groups.unverified].map((m) => m.key);
    expect(present).toContain("heart_rate");
    expect(present).toContain("sleep");
    expect(groups.absent).toContain("temperature");
    // every key of the catalogue is in exactly one place
    const placed = [...present, ...groups.absent, ...hiddenKeys()];
    expect(new Set(placed)).toEqual(new Set(MEASURE_KEYS));
    expect(new Set([...present, ...groups.absent]).size).toBe(present.length + groups.absent.length);
  });

  it("leaves the medical and sensitive measures out of every group unless the brand turns them on", () => {
    const hidden = hiddenKeys();
    expect(hidden.size).toBeGreaterThan(0);
    const off = groupMeasures(band, undefined, { medical: false });
    for (const key of hidden) {
      expect([...off.verified, ...off.unverified].map((m) => m.key)).not.toContain(key);
      expect(off.absent).not.toContain(key);
    }
    const on = groupMeasures(band, undefined, { medical: true });
    const shown = new Set([...on.verified, ...on.unverified].map((m) => m.key).concat(on.absent));
    for (const key of hidden) expect(shown.has(key), key).toBe(true);
  });

  it("the ring has a temperature measure, the band does not", () => {
    const ring = groupMeasures(measuresFor(ringId), undefined, { medical: false });
    expect([...ring.verified, ...ring.unverified].map((m) => m.key)).toContain("temperature");
    expect(ring.absent).not.toContain("temperature");
  });

  it("a device that is not known has nothing and everything is 'not on this device'", () => {
    const none = groupMeasures([], undefined, { medical: false });
    expect(none.verified).toEqual([]);
    expect(none.unverified).toEqual([]);
    expect(none.absent.length).toBe(MEASURE_KEYS.length - hiddenKeys().size);
  });
});
