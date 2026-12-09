// Runs against a live device twin. Skipped unless MOQ1_TWIN_URL is set, for example
//   MOQ1_TWIN_URL=ws://127.0.0.1:4242 npm test
// Start the twin first: uv run --directory <moq1> moq1 twin band-qc-01
// Node has no browser Origin, so it can talk to the twin directly (no dev proxy needed).

import { afterEach, describe, expect, it } from "vitest";
import { Band, type BandSnapshot } from "../src/band/band";

const base = process.env.MOQ1_TWIN_URL;
const run = base ? describe : describe.skip;

async function until(band: Band, ok: (s: BandSnapshot) => boolean, ms = 8000): Promise<BandSnapshot> {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (ok(band.snapshot)) return band.snapshot;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out; last snapshot ${JSON.stringify(band.snapshot)}`);
}

async function control(): Promise<{ send: (o: object) => void; close: () => void }> {
  const ws = new WebSocket(`${base}/control`);
  await new Promise((res, rej) => {
    ws.onopen = () => res(null);
    ws.onerror = () => rej(new Error("control socket failed"));
  });
  return { send: (o) => ws.send(JSON.stringify(o)), close: () => ws.close() };
}

run("against the device twin", () => {
  let band: Band | null = null;
  afterEach(async () => {
    const c = await control();
    c.send({ type: "fault", name: "disconnect", on: false });
    c.send({ type: "fault", name: "low_battery", on: false });
    c.close();
    band?.stop();
  });

  it("gets live heart rate and battery", async () => {
    const c = await control();
    c.send({ type: "set", field: "heart_rate", value: 118 });
    band = new Band({ url: `${base}/ble`, batteryPollMs: 500 });
    band.start();
    const s = await until(band, (x) => x.bpm === 118 && x.battery !== null);
    expect(s.link).toBe("connected");
    expect(s.battery).toBeGreaterThan(0);
    c.close();
  });

  it("follows a changed heart rate", async () => {
    const c = await control();
    band = new Band({ url: `${base}/ble` });
    band.start();
    await until(band, (x) => x.bpm !== null);
    c.send({ type: "set", field: "heart_rate", value: 151 });
    await until(band, (x) => x.bpm === 151);
    c.close();
  });

  it("shows not worn", async () => {
    const c = await control();
    band = new Band({ url: `${base}/ble` });
    band.start();
    await until(band, (x) => x.bpm !== null);
    c.send({ type: "fault", name: "not_worn", on: true });
    await until(band, (x) => x.bpm === null && x.hrProblem === "not_worn");
    c.send({ type: "fault", name: "not_worn", on: false });
    c.close();
  });

  it("recovers from a dropped link", async () => {
    const c = await control();
    c.send({ type: "set", field: "heart_rate", value: 90 });
    band = new Band({ url: `${base}/ble`, reconnectDelaysMs: [200, 400] });
    band.start();
    await until(band, (x) => x.bpm === 90);
    c.send({ type: "fault", name: "disconnect", on: true });
    await until(band, (x) => x.link === "reconnecting" && x.bpm === null);
    await until(band, (x) => x.link === "connected" && x.bpm === 90 && x.reconnects >= 1, 15000);
    c.close();
  });

  it("shows a low battery", async () => {
    const c = await control();
    band = new Band({ url: `${base}/ble`, batteryPollMs: 300 });
    band.start();
    await until(band, (x) => x.battery !== null);
    c.send({ type: "fault", name: "low_battery", on: true });
    const s = await until(band, (x) => x.battery !== null && x.battery <= 20);
    expect(s.battery).toBeLessThanOrEqual(20);
    c.close();
  });
});
