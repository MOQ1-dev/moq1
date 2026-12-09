import { describe, expect, it } from "vitest";
import { MAX_OUTBOX, Outbox } from "../src/outbox";
import { SESSION_SCHEMA } from "../src/records";
import { MAX_FLUSH_PER_PASS, sleepPayload, WEBHOOK_TIMEOUT_MS, WebhookClient, workoutPayload, type DeviceInfo } from "../src/webhook";
import type { WorkoutSummary } from "../src/workout";

const device: DeviceInfo = { id: "test-device", platform: "test-platform" };
const START = Date.UTC(2026, 8, 21, 14, 0, 0);

function summary(startedAt = START): WorkoutSummary {
  return {
    startedAt,
    endedAt: startedAt + 61_000,
    durationMs: 61_000,
    activeMs: 58_400,
    avgHr: 128,
    maxHrSeen: 171,
    samples: 55,
    zoneMs: [1000, 20_000, 30_000, 7000, 0, 0],
    steps: 90,
    gaps: [{ from: startedAt + 1000, to: startedAt + 3600 }],
    maxHr: 185,
  };
}

const night = { daysAgo: 0, startMin: 23 * 60, endMin: 7 * 60, stages: [{ stage: "deep", minutes: 90 }, { stage: 1, minutes: 30 }] };

type Call = { url: string; init: RequestInit; body: any };

/** A fetch that answers from a script and records every call. */
function fakeFetch(answers: (call: Call, n: number) => { ok: boolean; status: number } | "hang" | Error) {
  const calls: Call[] = [];
  const fn = (url: string, init: RequestInit) => {
    const call: Call = { url, init, body: JSON.parse(String(init.body)) };
    calls.push(call);
    const answer = answers(call, calls.length);
    if (answer instanceof Error) return Promise.reject(answer);
    if (answer === "hang") {
      return new Promise<never>((_, reject) => {
        init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    }
    return Promise.resolve(answer);
  };
  return { fn, calls };
}

const CONFIG = { url: "https://hooks.example.test/in", events: ["workout.finished" as const, "sleep.synced" as const] };

describe("payloads", () => {
  it("workout.finished has the documented shape and nothing personal", () => {
    const p = workoutPayload(summary(), device, START + 70_000);
    expect(p).toEqual({
      schema: "moq1.session.v1",
      event: "workout.finished",
      id: `workout.finished:${START}`,
      sentAt: "2026-09-21T14:01:10.000Z",
      device,
      workout: {
        startedAt: "2026-09-21T14:00:00.000Z",
        endedAt: "2026-09-21T14:01:01.000Z",
        durationSec: 61,
        activeSec: 58,
        avgHr: 128,
        maxHrSeen: 171,
        samples: 55,
        steps: 90,
        zoneSec: [1, 20, 30, 7, 0, 0],
        linkDrops: 1,
        maxHrSetting: 185,
      },
    });
    expect(p.schema).toBe(SESSION_SCHEMA);
    expect(Object.keys(p).sort()).toEqual(["device", "event", "id", "schema", "sentAt", "workout"]);
    expect(JSON.stringify(p)).not.toMatch(/name|mail|address|mac/i);
  });

  it("keeps null where the band gave no value", () => {
    const p = workoutPayload({ ...summary(), avgHr: null, maxHrSeen: null, steps: null, samples: 0 }, { id: null, platform: "p" }, START);
    expect(p.workout).toMatchObject({ avgHr: null, maxHrSeen: null, steps: null, samples: 0 });
    expect(p.device.id).toBeNull();
  });

  it("sleep.synced lists nights with minutes per stage, unnamed stages as numbers", () => {
    const readAt = new Date(2026, 5, 10, 12, 0);
    const p = sleepPayload([night], device, readAt, readAt.getTime());
    expect(p.event).toBe("sleep.synced");
    expect(p.id).toBe(`sleep.synced:${readAt.getTime()}`);
    expect(Object.keys(p).sort()).toEqual(["device", "event", "id", "schema", "sentAt", "sleep"]);
    expect(p.sleep?.nights).toEqual([
      {
        date: "2026-06-10",
        start: new Date(2026, 5, 9, 23, 0).toISOString(),
        end: new Date(2026, 5, 10, 7, 0).toISOString(),
        totalMinutes: 120,
        stages: [{ stage: "deep", minutes: 90 }, { stage: 1, minutes: 30 }],
      },
    ]);
  });
});

describe("WebhookClient delivery", () => {
  function setup(answers: Parameters<typeof fakeFetch>[0], config: typeof CONFIG | null = CONFIG, timeoutMs = 10_000) {
    const outbox = new Outbox(null);
    const f = fakeFetch(answers);
    let now = START;
    const client = new WebhookClient({ config: config ?? undefined, outbox, fetch: f.fn, now: () => now, timeoutMs, gate: () => true });
    return { client, outbox, ...f, advance: (ms: number) => (now += ms) };
  }

  describe("consent gate", () => {
    function gated(status = 204) {
      const outbox = new Outbox(null);
      const f = fakeFetch(() => ({ ok: status < 400, status }));
      let allowed = false;
      const client = new WebhookClient({ config: CONFIG, outbox, fetch: f.fn, gate: () => allowed });
      return { client, outbox, ...f, allow: (v: boolean) => (allowed = v) };
    }

    it("with no gate at all nothing is sent or queued", async () => {
      const outbox = new Outbox(null);
      const f = fakeFetch(() => ({ ok: false, status: 500 }));
      const client = new WebhookClient({ config: CONFIG, outbox, fetch: f.fn });
      await client.workoutFinished(summary(), device);
      await client.sleepSynced([night], device);
      await client.flush(true);
      expect(f.calls).toHaveLength(0);
      expect(outbox.size).toBe(0);
    });

    it("without consent send neither queues nor sends, and flush does nothing", async () => {
      const g = gated(500);
      await g.client.workoutFinished(summary(), device);
      await g.client.sleepSynced([night], device);
      expect(g.calls).toHaveLength(0);
      expect(g.outbox.size).toBe(0);
      expect(g.client.sharing).toBe(false);

      // something already queued (an older session) is not sent either
      g.outbox.add({ id: "old", url: CONFIG.url, payload: { event: "workout.finished" }, createdAt: 0, lastError: "x", nextAttemptAt: 0 }, 0);
      await g.client.flush(true);
      expect(g.calls).toHaveLength(0);
      expect(g.outbox.size).toBe(1);
    });

    it("sends once consent is given, and clearQueue drops what waits", async () => {
      const g = gated(500);
      g.allow(true);
      await g.client.workoutFinished(summary(), device);
      expect(g.calls).toHaveLength(1);
      expect(g.outbox.size).toBe(1); // failed: queued
      g.allow(false);
      g.client.clearQueue();
      expect(g.outbox.size).toBe(0);
      await g.client.flush(true);
      await g.client.workoutFinished(summary(START + 1000), device);
      expect(g.calls).toHaveLength(1); // nothing more is sent
      expect(g.outbox.size).toBe(0);
    });

    it("an unconfigured brand never shares, even with consent", () => {
      const outbox = new Outbox(null);
      const client = new WebhookClient({ outbox, gate: () => true });
      expect(client.sharing).toBe(false);
    });
  });

  it("POSTs JSON for a finished workout, with no credentials or referrer", async () => {
    const { client, calls, outbox } = setup(() => ({ ok: true, status: 204 }));
    await client.workoutFinished(summary(), device);
    expect(calls).toHaveLength(1);
    const [call] = calls as [Call];
    expect(call.url).toBe(CONFIG.url);
    expect(call.init.method).toBe("POST");
    expect(call.init.headers).toEqual({ "content-type": "application/json" });
    expect(call.init.credentials).toBe("omit");
    expect(call.init.referrerPolicy).toBe("no-referrer");
    expect(call.body.schema).toBe("moq1.session.v1");
    expect(call.body.event).toBe("workout.finished");
    expect(outbox.size).toBe(0);
    expect(outbox.last).toMatchObject({ ok: true, status: 204, event: "workout.finished" });
  });

  it("sends only the events the brand asked for, and nothing when unconfigured", async () => {
    const only = setup(() => ({ ok: true, status: 200 }), { url: CONFIG.url, events: ["sleep.synced"] });
    await only.client.workoutFinished(summary(), device);
    expect(only.calls).toHaveLength(0);
    await only.client.sleepSynced([night], device, new Date(2026, 5, 10));
    expect(only.calls).toHaveLength(1);

    const none = setup(() => ({ ok: true, status: 200 }), null);
    expect(none.client.configured).toBe(false);
    await none.client.workoutFinished(summary(), device);
    await none.client.flush(true);
    expect(none.calls).toHaveLength(0);
  });

  it("does not send a sleep event with no nights", async () => {
    const { client, calls } = setup(() => ({ ok: true, status: 200 }));
    await client.sleepSynced([], device);
    expect(calls).toHaveLength(0);
  });

  it("shows only the host of the URL", () => {
    const { client } = setup(() => ({ ok: true, status: 200 }), { url: "https://hooks.example.test:8443/secret/path?x=1", events: ["workout.finished"] });
    expect(client.host).toBe("hooks.example.test:8443");
  });

  it("queues a non-2xx answer, a network error and a timeout", async () => {
    const a = setup(() => ({ ok: false, status: 503 }));
    await a.client.workoutFinished(summary(), device);
    expect(a.outbox.size).toBe(1);
    expect(a.outbox.list()[0]?.lastError).toBe("HTTP 503");
    expect(a.outbox.last).toMatchObject({ ok: false, status: 503 });

    const b = setup(() => new TypeError("Failed to fetch"));
    await b.client.workoutFinished(summary(), device);
    expect(b.outbox.list()[0]?.lastError).toBe("Failed to fetch");

    const c = setup(() => "hang", CONFIG, 20);
    await c.client.workoutFinished(summary(), device);
    expect(c.outbox.size).toBe(1);
    expect(c.outbox.last?.error).toMatch(/no answer within/);
  });

  it("uses a 10 second timeout by default", async () => {
    const outbox = new Outbox(null);
    const f = fakeFetch(() => ({ ok: true, status: 200 }));
    const client = new WebhookClient({ config: CONFIG, outbox, fetch: f.fn, gate: () => true });
    await client.workoutFinished(summary(), device);
    expect(WEBHOOK_TIMEOUT_MS).toBe(10_000);
    expect((f.calls[0]?.init.signal as AbortSignal).aborted).toBe(false); // a signal is passed, not yet fired
  });

  it("retries queued payloads after the backoff when the next event arrives, with the same id", async () => {
    const { client, outbox, calls, advance } = setup((_, n) => (n === 1 ? { ok: false, status: 500 } : { ok: true, status: 200 }));
    await client.workoutFinished(summary(START), device);
    expect(outbox.size).toBe(1);

    // too early: the next event is sent, the queued one waits for its backoff
    await client.workoutFinished(summary(START + 600_000), device);
    expect(calls.map((c) => c.body.id)).toEqual([`workout.finished:${START}`, `workout.finished:${START + 600_000}`]);
    expect(outbox.size).toBe(1);

    advance(31_000);
    await client.workoutFinished(summary(START + 1_200_000), device);
    expect(calls.map((c) => c.body.id)).toEqual([
      `workout.finished:${START}`,
      `workout.finished:${START + 600_000}`,
      `workout.finished:${START + 1_200_000}`,
      `workout.finished:${START}`, // the retry carries the original id and payload
    ]);
    expect(calls[3]?.body.sentAt).toBe(calls[0]?.body.sentAt);
    expect(outbox.size).toBe(0);
  });

  it("flush(true) is 'retry now': ignores the backoff, delivers, empties the outbox", async () => {
    const { client, outbox, calls } = setup((_, n) => (n === 1 ? { ok: false, status: 500 } : { ok: true, status: 200 }));
    await client.workoutFinished(summary(), device);
    await client.flush(); // not due yet
    expect(calls).toHaveLength(1);
    await client.flush(true);
    expect(calls).toHaveLength(2);
    expect(outbox.size).toBe(0);
    expect(outbox.last).toMatchObject({ ok: true });
  });

  it("a failing retry stays queued with a later next attempt", async () => {
    const { client, outbox, advance } = setup(() => ({ ok: false, status: 500 }));
    await client.workoutFinished(summary(), device);
    advance(31_000);
    await client.flush();
    const [queued] = outbox.list();
    expect(queued?.attempts).toBe(2);
    expect(queued?.nextAttemptAt).toBeGreaterThan(START + 31_000 + 59_000);
  });

  it("does not send, show or drop another brand's queue", async () => {
    const other = "https://other.example.test/x";
    const { client, outbox, calls } = setup(() => ({ ok: false, status: 500 }));
    for (let n = 0; n < 3; n++) outbox.add({ id: `old${n}`, url: other, payload: { event: "workout.finished" }, createdAt: 0, lastError: "x" }, 0);
    await client.flush(true);
    expect(calls).toHaveLength(0);
    expect(outbox.size).toBe(0); // the other brand's three are not this brand's "waiting"
    for (let n = 0; n < MAX_OUTBOX + 5; n++) await client.workoutFinished(summary(START + n * 1000), device);
    expect(outbox.size).toBe(MAX_OUTBOX);
    outbox.scopeTo(other);
    expect(outbox.list().map((i) => i.id)).toEqual(["old0", "old1", "old2"]); // never evicted
  });

  it("tries at most 5 queued deliveries per pass, oldest first, so the next event is not stuck", async () => {
    const { client, outbox, calls } = setup(() => ({ ok: false, status: 500 }));
    for (let n = 0; n < 12; n++) outbox.add({ id: `q${n}`, url: CONFIG.url, payload: { event: "workout.finished" }, createdAt: n, lastError: "x" }, 0);
    await client.flush(true);
    expect(calls.map((c) => c.body.event)).toHaveLength(MAX_FLUSH_PER_PASS);
    expect(outbox.list().filter((i) => i.attempts === 2).map((i) => i.id)).toEqual(["q0", "q1", "q2", "q3", "q4"]);
    expect(outbox.size).toBe(12);

    // a new event is posted first, then at most 5 retries
    calls.length = 0;
    await client.workoutFinished(summary(), device);
    expect(calls).toHaveLength(1 + MAX_FLUSH_PER_PASS);
    expect(calls[0]?.body.id).toBe(`workout.finished:${START}`);
  });

  it("caps the outbox at 20 during a long outage and counts what it dropped", async () => {
    const { client, outbox } = setup(() => ({ ok: false, status: 500 }));
    for (let n = 0; n < MAX_OUTBOX + 5; n++) await client.workoutFinished(summary(START + n * 1000), device);
    expect(outbox.size).toBe(MAX_OUTBOX);
    expect(outbox.dropped).toBe(5);
    expect(outbox.list()[0]?.id).toBe(`workout.finished:${START + 5000}`);
  });

  it("never rejects, whatever fetch does", async () => {
    const { client } = setup(() => {
      throw new Error("sync failure");
    });
    await expect(client.workoutFinished(summary(), device)).resolves.toBeUndefined();
  });
});
