// The wiring check of the Playground: every control of the device panel, in both directions, for both
// devices. Each row is one test, generated from the tables below.
//
//   device -> app: a control of the panel changes the shared twin (host.snapshot()), the packets the
//                  spec documents for it show in the twin's packet log (decoded with the SDK codec,
//                  never hard-coded bytes), and the app in the frame shows it in the right unit.
//   app -> device: an action of the app (measure, workout, sleep sync) sends the commands the spec
//                  documents; the twin answers and the app shows the answer.
//
// Timing. The spec documents no interval, timeout or duration for a live measurement, for the
// answer stream or for the activity report. The twin streams once per second and reports activity
// at most every 2 s (its own choices, twin/ts/src/engine.ts), and the app gives up an on-demand
// measurement after 45 s (its own choice). So every "the app shows it" wait below uses
// STREAM_WAIT_MS, a test timeout of four stream intervals, and says "not in the spec".
//
// Run: npm run build:site (apps/whitelabel-web), npm run build, then npm run e2e (this folder).

import fs from "node:fs";
import path from "node:path";
import { expect, test, type FrameLocator, type Page } from "@playwright/test";
import { createDeviceCodec, type Codec } from "../../../sdk/ts/src/index";

/** The device's SDK codec. createDeviceCodec types `encode` by command name; the tests build
 *  requests from names held in tables, so they use the codec's own untyped methods. */
type DeviceCodec = Codec;
type Decoded = ReturnType<DeviceCodec["decode"]>;
const codecOf = (device: DeviceId): DeviceCodec => createDeviceCodec(device) as unknown as Codec;

const DEVICES = ["band-qc-01", "ring-qc-01"] as const;
type DeviceId = (typeof DEVICES)[number];

/** Not in the spec: four times the twin's own stream interval of 1 s. */
const STREAM_WAIT_MS = 12000;
/** Not in the spec: the app's own reconnect backoff plus the twin's reconnect delay of 1 s. */
const RECONNECT_WAIT_MS = 15_000;

const REPO = path.resolve(process.cwd(), "../..");

// ----------------------------------------------------------------------------- helpers

const app = (page: Page) => page.frameLocator('[data-testid="app-frame"]');

async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/playground/${query}`);
  await expect(page.getByTestId("view")).toHaveAttribute("data-view", /^(2d|3d)$/);
  await expect.poll(() => page.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
}

async function appConnected(page: Page): Promise<void> {
  await expect(app(page).getByTestId("link-status")).toHaveAttribute("data-state", "connected");
}

/** Open the Playground on a device, wait for the app to be linked and for its start-up reads. */
async function start(page: Page, device: DeviceId): Promise<DeviceCodec> {
  await open(page, `?view=2d&device=${device}&lang=en`);
  await appConnected(page);
  await expect(app(page).getByTestId("battery")).toBeVisible();
  return codecOf(device);
}

const snap = (page: Page) => page.evaluate(() => window.moq1Playground!.host.snapshot());

/** How many packet-log records the twin has seen so far. */
const mark = (page: Page) => page.evaluate(() => window.moq1Playground!.host.twin.log.total);

interface Rec {
  direction: string;
  char_uuid: string;
  hex: string;
  command: string | null;
  kind: string | null;
  summary: string;
  unknown_fields: string[];
  note: string | null;
}

const recordsSince = (page: Page, m: number): Promise<Rec[]> =>
  page.evaluate((from) => {
    const log = window.moq1Playground!.host.twin.log;
    const n = log.total - from;
    return n > 0 ? (log.toDicts().slice(-n) as unknown as Rec[]) : [];
  }, m);

/** A packet of the log, decoded with the SDK codec (the spec). */
interface Packet {
  dir: "in" | "out";
  command: string;
  kind: string;
  fields: Decoded["fields"];
  hex: string;
}

const hexOf = (bytes: ArrayLike<number>) =>
  Array.from(bytes as ArrayLike<number>, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .toUpperCase();
const norm = (hex: string) => hex.replace(/\s+/g, "").toUpperCase();
const bytesOf = (hex: string) => (norm(hex).match(/../g) ?? []).map((h) => parseInt(h, 16));

function toPackets(codec: DeviceCodec, recs: Rec[]): Packet[] {
  const out: Packet[] = [];
  for (const r of recs) {
    if ((r.direction !== "in" && r.direction !== "out") || !r.hex) continue;
    try {
      const d = codec.decode(bytesOf(r.hex), { char: r.char_uuid });
      out.push({ dir: r.direction, command: d.command, kind: d.kind, fields: d.fields, hex: norm(r.hex) });
    } catch {
      // a damaged or unknown packet is not one of the packets looked for
    }
  }
  return out;
}

const packetsSince = async (page: Page, codec: DeviceCodec, m: number) => toPackets(codec, await recordsSince(page, m));

/** Wait until a packet since `m` matches; returns it. */
async function waitPacket(
  page: Page,
  codec: DeviceCodec,
  m: number,
  what: string,
  pred: (p: Packet) => boolean,
  timeout = STREAM_WAIT_MS,
): Promise<Packet> {
  let found: Packet | undefined;
  await expect
    .poll(
      async () => {
        found = (await packetsSince(page, codec, m)).find(pred);
        return found !== undefined;
      },
      { message: `packet: ${what}`, timeout },
    )
    .toBe(true);
  return found as Packet;
}

const isOut = (command: string, kind?: string) => (p: Packet) => p.dir === "out" && p.command === command && (kind === undefined || p.kind === kind);

const slider = (page: Page, field: string) => page.getByTestId(`slider-${field}`);

/** True when `wanted` appears in `seq` in that order (other items may sit between). */
function inOrder(seq: string[], wanted: string[]): boolean {
  let i = 0;
  for (const s of seq) if (s === wanted[i]) i += 1;
  return i === wanted.length;
}

const fmtEn = (n: number) => new Intl.NumberFormat("en").format(n);
const clock = (minutes: number) => {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** One row of the wiring check: a test named "id [device]". */
function row(id: string, device: DeviceId | null, body: (a: { page: Page }) => Promise<void>, timeout?: number): void {
  const full = device ? `${id} [${device}]` : id;
  test(full, async ({ page }) => {
    if (timeout) test.setTimeout(timeout);
    await body({ page });
  });
}

// ----------------------------------------------------------------------------- device -> app: sliders

for (const device of DEVICES) {
  row("slider-heart_rate", device, async ({ page }) => {
    const codec = await start(page, device);
    // two values in a row: the second must replace the first (nothing stale)
    for (const value of [133, 61]) {
      const m = await mark(page);
      await slider(page, "heart_rate").fill(String(value));
      expect((await snap(page)).heart_rate).toBe(value);
      expect((await snap(page)).recording).toBeNull(); // a value set by hand ends the recording
      await expect(page.getByTestId("val-heart_rate")).toHaveText(String(value));
      // by spec the value travels in the live answer (realtime_start), not in a report of its own
      const p = await waitPacket(page, codec, m, `realtime_start answer with heart rate ${value}`, (q) => isOut("realtime_start")(q) && q.fields.data_type === "heart_rate" && q.fields.value === value);
      expect(p.fields.error_code).toBe("ok");
      expect(p.hex).toBe(hexOf(codec.encodeResponse("realtime_start", { data_type: "heart_rate", error_code: "ok", value })));
      await expect(app(page).getByTestId("live-hr")).toHaveText(String(value), { timeout: STREAM_WAIT_MS });
      await expect(app(page).getByTestId("live-status")).toContainText("bpm");
    }
  });
}

/** SpO2 and HRV reach the app only through an on-demand measurement (the app's design). */
function measureRow(kind: "spo2" | "hrv", values: [number, number]): void {
  const field = kind;
  for (const device of DEVICES) {
    row(`slider-${field}`, device, async ({ page }) => {
      const codec = await start(page, device);
      const live = app(page).getByTestId(`live-${kind}`);
      const [first, second] = values;
      const m = await mark(page);
      await slider(page, field).fill(String(first));
      expect((await snap(page))[field]).toBe(first);
      await expect(page.getByTestId(`val-${field}`)).toHaveText(String(first));
      await app(page).getByTestId(`measure-${kind}`).click();
      await expect(live).toHaveText(String(first), { timeout: STREAM_WAIT_MS });
      // the commands of the flow, in order: stop heart rate, start the measurement, its answer,
      // stop it, heart rate again (the spec has no progress or result packet for a measurement)
      await expect
        .poll(async () => inOrder((await packetsSince(page, codec, m)).map((p) => `${p.dir}:${p.command}:${p.fields.data_type ?? ""}`), [
          "in:realtime_stop:heart_rate",
          `in:realtime_start:${kind}`,
          `out:realtime_start:${kind}`,
          `in:realtime_stop:${kind}`,
          "in:realtime_start:heart_rate",
        ]), { timeout: STREAM_WAIT_MS })
        .toBe(true);
      const packets = await packetsSince(page, codec, m);
      const startPacket = packets.find((p) => p.dir === "in" && p.command === "realtime_start" && p.fields.data_type === kind);
      expect(startPacket?.hex).toBe(hexOf(codec.encodeRequest("realtime_start", { data_type: kind, action: "start" })));
      const stop = packets.find((p) => p.dir === "in" && p.command === "realtime_stop" && p.fields.data_type === kind);
      expect(stop?.hex).toBe(hexOf(codec.encodeRequest("realtime_stop", { data_type: kind })));
      const answer = packets.find((p) => p.dir === "out" && p.command === "realtime_start" && p.fields.data_type === kind);
      expect(answer?.hex).toBe(hexOf(codec.encodeResponse("realtime_start", { data_type: kind, error_code: "ok", value: first })));
      // a new value shows only after the next measurement: the app does not poll these two
      await slider(page, field).fill(String(second));
      await page.waitForTimeout(1500);
      await expect(live).toHaveText(String(first));
      await app(page).getByTestId(`measure-${kind}`).click();
      await expect(live).toHaveText(String(second), { timeout: STREAM_WAIT_MS });
    });
  }
}
measureRow("spo2", [92, 99]);
measureRow("hrv", [77, 120]);

for (const device of DEVICES) {
  row("slider-battery", device, async ({ page }) => {
    const codec = await start(page, device);
    const bar = app(page).getByTestId("battery");
    for (const level of [73, 10, 100]) {
      const m = await mark(page);
      await slider(page, "battery").fill(String(level));
      expect((await snap(page)).battery).toBe(level);
      await expect(page.getByTestId("val-battery")).toHaveText(String(level));
      // spec: a battery change is a device_report packet (kind battery) with level and charging
      const p = await waitPacket(page, codec, m, `device_report battery ${level}`, (q) => isOut("device_report", "battery")(q) && q.fields.level === level);
      expect(p.hex).toBe(hexOf(codec.encodeResponse("device_report", { level, charging: false }, "battery")));
      await expect(bar).toHaveText(`battery ${level}%`, { timeout: STREAM_WAIT_MS });
      // the low-battery banner is the app's own threshold (15%), not in the spec
      if (level <= 15) await expect(app(page).getByTestId("banner-low-battery")).toContainText(`${level}%`);
      else await expect(app(page).getByTestId("banner-low-battery")).toBeHidden();
    }
  });

  row("slider-steps", device, async ({ page }) => {
    const codec = await start(page, device);
    for (const steps of [1250, 300]) {
      const m = await mark(page);
      await slider(page, "steps").fill(String(steps));
      expect((await snap(page)).steps).toBe(steps);
      await expect(page.getByTestId("val-steps")).toHaveText(String(steps));
      // spec: device_report kind live_activity (steps, calories, distance). Its pace is not in the spec.
      const p = await waitPacket(page, codec, m, `live_activity with ${steps} steps`, (q) => isOut("device_report", "live_activity")(q) && q.fields.steps === steps, 6000);
      await expect(app(page).getByTestId("live-steps")).toHaveText(fmtEn(steps), { timeout: STREAM_WAIT_MS });
      // calories are rounded to whole kcal by the app; the packet value is scaled (scale confidence: unknown)
      await expect(app(page).getByTestId("live-calories")).toHaveText(fmtEn(Math.round(Number(p.fields.calories))));
      await expect(app(page).getByTestId("live-distance")).toHaveText(fmtEn(Number(p.fields.distance)));
    }
  });
}

// ----------------------------------------------------------------------------- device -> app: toggles

for (const device of DEVICES) {
  row("toggle-worn", device, async ({ page }) => {
    const codec = await start(page, device);
    const m = await mark(page);
    await page.getByTestId("toggle-worn").uncheck();
    expect((await snap(page)).worn).toBe(false);
    await expect(page.getByTestId("val-worn")).toHaveText("no");
    // spec: no packet of its own; the next live answer carries error_code not_worn and value 0 (community)
    const p = await waitPacket(page, codec, m, "realtime_start answer not_worn", (q) => isOut("realtime_start")(q) && q.fields.error_code === "not_worn");
    expect(p.fields.value).toBe(0);
    expect((await packetsSince(page, codec, m)).some((q) => q.command === "device_report")).toBe(false);
    await expect(app(page).getByTestId("banner-not-worn")).toBeVisible({ timeout: STREAM_WAIT_MS });
    await expect(app(page).getByTestId("live-hr")).toHaveText("--");
    await page.getByTestId("toggle-worn").check();
    expect((await snap(page)).worn).toBe(true);
    await expect(app(page).getByTestId("banner-not-worn")).toBeHidden({ timeout: STREAM_WAIT_MS });
  });

  row("toggle-charging", device, async ({ page }) => {
    const codec = await start(page, device);
    const m = await mark(page);
    await page.getByTestId("toggle-charging").check();
    expect((await snap(page)).charging).toBe(true);
    await expect(page.getByTestId("val-charging")).toHaveText("yes");
    const p = await waitPacket(page, codec, m, "device_report battery charging", (q) => isOut("device_report", "battery")(q) && q.fields.charging === true);
    expect(p.hex).toBe(hexOf(codec.encodeResponse("device_report", { level: Number(p.fields.level), charging: true }, "battery")));
    await expect(app(page).getByTestId("battery")).toContainText("(charging)", { timeout: STREAM_WAIT_MS });
    // unlike the charging fault, the toggle does not drop the link
    expect((await snap(page)).link_up).toBe(true);
    expect((await recordsSince(page, m)).some((r) => r.command === "disconnect")).toBe(false);
    await page.getByTestId("toggle-charging").uncheck();
    await expect(app(page).getByTestId("battery")).not.toContainText("(charging)", { timeout: STREAM_WAIT_MS });
  });
}

// ----------------------------------------------------------------------------- device -> app: faults

const injected = (recs: Rec[], name: string) => recs.find((r) => r.direction === "fault" && r.command === "inject" && r.summary.includes(`name=${name}`));
const noProtocolPacketFor = (recs: Rec[], name: string) => !recs.some((r) => r.direction === "fault" && r.command === "inject" && r.summary.includes(`name=${name}`) && r.hex !== "");

for (const device of DEVICES) {
  row("fault-latency", device, async ({ page }) => {
    const codec = await start(page, device);
    const request = Array.from(codec.encodeRequest("battery"));
    const roundTrip = () =>
      page.evaluate(
        (bytes) =>
          new Promise<number>((resolve) => {
            const h = window.moq1Playground!.host;
            const t0 = performance.now();
            const fn = (out: { data: Uint8Array }) => {
              if (out.data[0] !== bytes[0]) return; // an answer to this request, not a stream packet
              h.removeNotifyListener(fn);
              resolve(performance.now() - t0);
            };
            h.addNotifyListener(fn);
            h.write(h.uartWriteUuid(), bytes);
          }),
        request,
      );
    // compared with a measured baseline, not a fixed number: a busy CI runner delays every timer
    const baseline = await roundTrip();
    const m = await mark(page);
    await page.getByTestId("fault-latency").click();
    await expect(page.getByTestId("fault-latency")).toHaveAttribute("aria-pressed", "true");
    expect((await snap(page)).faults).toContain("latency");
    const recs = await recordsSince(page, m);
    expect(injected(recs, "latency")?.summary).toContain("latency_ms=300.0"); // the label says 300 ms; the twin adds 50 ms of jitter
    expect(noProtocolPacketFor(recs, "latency")).toBe(true); // the spec has no packet for a link delay
    // the delay is applied each way: about 2 x 300 ms (jitter 50 ms), the panel's choice, not the spec's
    const slow = await roundTrip();
    expect(slow).toBeGreaterThan(450);
    expect(slow).toBeGreaterThan(baseline + 350);
    expect(slow).toBeLessThan(2500 + baseline);
    // the app still gets its data, only later
    await slider(page, "heart_rate").fill("111");
    await expect(app(page).getByTestId("live-hr")).toHaveText("111", { timeout: STREAM_WAIT_MS + 2000 });
    await page.getByTestId("fault-latency").click();
    await expect(page.getByTestId("fault-latency")).toHaveAttribute("aria-pressed", "false");
    expect(await roundTrip()).toBeLessThan(slow - 300);
  });

  row("fault-mtu", device, async ({ page }) => {
    await start(page, device);
    const mtu = () => page.evaluate(() => window.moq1Playground!.host.link.config.mtu);
    // the twin's default link size is already the Bluetooth LE minimum of 23, so this fault changes
    // nothing that can be seen: it is wired (state, log) but inert by design (see the doc)
    expect(await mtu()).toBe(23);
    const m = await mark(page);
    await page.getByTestId("fault-mtu").click();
    await expect(page.getByTestId("fault-mtu")).toHaveAttribute("aria-pressed", "true");
    expect((await snap(page)).faults).toContain("mtu");
    expect(injected(await recordsSince(page, m), "mtu")?.summary).toContain("mtu=23");
    expect(await mtu()).toBe(23);
    // the app keeps working: a heart-rate change still arrives
    await slider(page, "heart_rate").fill("99");
    await expect(app(page).getByTestId("live-hr")).toHaveText("99", { timeout: STREAM_WAIT_MS });
    await page.getByTestId("fault-mtu").click();
    await expect(page.getByTestId("fault-mtu")).toHaveAttribute("aria-pressed", "false");
    expect((await snap(page)).faults).not.toContain("mtu");
    expect(await mtu()).toBe(23);
  });

  row("fault-packet_loss", device, async ({ page }) => {
    const codec = await start(page, device);
    const request = Array.from(codec.encodeRequest("battery"));
    const burst = async () => {
      const m = await mark(page);
      await page.evaluate((bytes) => {
        const h = window.moq1Playground!.host;
        for (let i = 0; i < 40; i++) h.write(h.uartWriteUuid(), bytes);
      }, request);
      const recs = await recordsSince(page, m);
      return { lost: recs.filter((r) => r.direction === "fault" && r.command === "packet_loss").length, recs };
    };
    expect((await burst()).lost).toBe(0);
    const m = await mark(page);
    await page.getByTestId("fault-packet_loss").click();
    await expect(page.getByTestId("fault-packet_loss")).toHaveAttribute("aria-pressed", "true");
    expect(injected(await recordsSince(page, m), "packet_loss")?.summary).toContain("p=0.3");
    // 40 requests at 30%: the seeded random numbers lose some (chance of none: 0.7^40)
    const lossy = await burst();
    expect(lossy.lost).toBeGreaterThan(0);
    expect(lossy.recs.find((r) => r.command === "packet_loss")?.summary).toMatch(/direction=(in|out)/);
    // the app keeps its link through the loss
    await expect(app(page).getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await page.getByTestId("fault-packet_loss").click();
    expect((await burst()).lost).toBe(0);
    await expect(app(page).getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  });

  row("fault-disconnect", device, async ({ page }) => {
    const codec = await start(page, device);
    const m = await mark(page);
    await page.getByTestId("fault-disconnect").click();
    expect((await snap(page)).link_up).toBe(false);
    await expect(page.getByTestId("val-link")).toHaveText("down");
    expect((await recordsSince(page, m)).some((r) => r.direction === "fault" && r.command === "disconnect")).toBe(true);
    await expect(app(page).getByTestId("banner-reconnecting")).toBeVisible({ timeout: STREAM_WAIT_MS });
    // the twin brings the link back after 1 s (its own choice); the app reconnects with its backoff
    await expect(page.getByTestId("val-link")).toHaveText("up", { timeout: RECONNECT_WAIT_MS });
    await appConnected(page);
    // the app repeats its start-up reads and starts heart rate again, as the spec's commands
    await waitPacket(page, codec, m, "set_time after the link is back", (p) => p.dir === "in" && p.command === "set_time", RECONNECT_WAIT_MS);
    await waitPacket(page, codec, m, "battery after the link is back", (p) => p.dir === "in" && p.command === "battery", RECONNECT_WAIT_MS);
    const m2 = await mark(page);
    await slider(page, "heart_rate").fill("142");
    await expect(app(page).getByTestId("live-hr")).toHaveText("142", { timeout: STREAM_WAIT_MS });
    expect((await packetsSince(page, codec, m2)).some((p) => isOut("realtime_start")(p))).toBe(true);
  });

  row("fault-low_battery", device, async ({ page }) => {
    const codec = await start(page, device);
    await slider(page, "battery").fill("80");
    await expect(app(page).getByTestId("battery")).toHaveText("battery 80%", { timeout: STREAM_WAIT_MS });
    const m = await mark(page);
    await page.getByTestId("fault-low_battery").click();
    expect((await snap(page)).faults).toContain("low_battery");
    expect((await snap(page)).battery).toBe(5);
    await expect(slider(page, "battery")).toBeDisabled();
    await expect(page.getByTestId("held-battery")).toBeVisible();
    const p = await waitPacket(page, codec, m, "device_report battery 5", (q) => isOut("device_report", "battery")(q) && q.fields.level === 5);
    expect(p.hex).toBe(hexOf(codec.encodeResponse("device_report", { level: 5, charging: false }, "battery")));
    await expect(app(page).getByTestId("battery")).toHaveText("battery 5%", { timeout: STREAM_WAIT_MS });
    await expect(app(page).getByTestId("banner-low-battery")).toContainText("5%");
    await page.getByTestId("fault-low_battery").click();
    await expect(slider(page, "battery")).toBeEnabled();
    expect((await snap(page)).battery).toBe(80);
    await expect(app(page).getByTestId("battery")).toHaveText("battery 80%", { timeout: STREAM_WAIT_MS });
    await expect(app(page).getByTestId("banner-low-battery")).toBeHidden();
  });

  row("fault-not_worn", device, async ({ page }) => {
    const codec = await start(page, device);
    const m = await mark(page);
    await page.getByTestId("fault-not_worn").click();
    expect((await snap(page)).faults).toContain("not_worn");
    expect((await snap(page)).worn).toBe(false);
    await expect(page.getByTestId("toggle-worn")).toBeDisabled();
    await expect(page.getByTestId("held-worn")).toBeVisible();
    const p = await waitPacket(page, codec, m, "realtime_start answer not_worn", (q) => isOut("realtime_start")(q) && q.fields.error_code === "not_worn");
    expect(p.fields.value).toBe(0);
    await expect(app(page).getByTestId("banner-not-worn")).toBeVisible({ timeout: STREAM_WAIT_MS });
    await page.getByTestId("fault-not_worn").click();
    await expect(page.getByTestId("toggle-worn")).toBeEnabled();
    expect((await snap(page)).worn).toBe(true);
    await expect(app(page).getByTestId("banner-not-worn")).toBeHidden({ timeout: STREAM_WAIT_MS });
  });

  row("fault-charging", device, async ({ page }) => {
    const codec = await start(page, device);
    const m = await mark(page);
    await page.getByTestId("fault-charging").click();
    const s = await snap(page);
    expect(s.faults).toContain("charging");
    expect(s.charging).toBe(true);
    await expect(page.getByTestId("toggle-charging")).toBeDisabled();
    // spec edge case "charging starts" (vendor-doc): the band may restart its link, so the twin drops it
    const recs = await recordsSince(page, m);
    expect(recs.some((r) => r.direction === "fault" && r.command === "disconnect" && r.summary.includes("charging starts"))).toBe(true);
    await expect(page.getByTestId("val-link")).toHaveText("up", { timeout: RECONNECT_WAIT_MS });
    await appConnected(page);
    const p = await waitPacket(page, codec, m, "battery answer charging", (q) => q.dir === "out" && (q.command === "battery" || q.command === "device_report") && q.fields.charging === true, RECONNECT_WAIT_MS);
    expect(p.fields.charging).toBe(true);
    await expect(app(page).getByTestId("battery")).toContainText("(charging)", { timeout: RECONNECT_WAIT_MS });
    await page.getByTestId("fault-charging").click();
    await expect(page.getByTestId("toggle-charging")).toBeEnabled();
    expect((await snap(page)).charging).toBe(false);
    await expect(app(page).getByTestId("battery")).not.toContainText("(charging)", { timeout: RECONNECT_WAIT_MS });
  });
}

// ----------------------------------------------------------------------------- device -> app: recordings

interface RecInfo {
  device: DeviceId;
  category: string;
  name: string;
  durationS: number;
  hr: [number, number];
}

function loadRecording(device: DeviceId, category: string, name: string): RecInfo {
  const file = path.join(REPO, "devices", category, device, "recordings", `${name}.jsonl`);
  const samples = fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .slice(1)
    .map((l) => JSON.parse(l) as { t: number; heart_rate: number });
  const hrs = samples.map((s) => s.heart_rate);
  return { device, category, name, durationS: samples[samples.length - 1]!.t, hr: [Math.min(...hrs), Math.max(...hrs)] };
}

const RECORDINGS: RecInfo[] = [
  ...["resting", "sleep-night", "workout"].map((n) => loadRecording("band-qc-01", "band", n)),
  loadRecording("ring-qc-01", "ring", "resting"),
];
const SPEEDS = [1, 10, 60] as const;

const m_ss = (s: number) => `${Math.floor(Math.floor(s) / 60)}:${String(Math.floor(s) % 60).padStart(2, "0")}`;
/** The recording position the panel shows, in seconds, from "name m:ss/m:ss". */
const shownSeconds = async (page: Page): Promise<number | null> => {
  const text = (await page.getByTestId("val-recording").textContent()) ?? "";
  const m = /(\d+):(\d\d)\/(\d+):(\d\d)$/.exec(text.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

for (const rec of RECORDINGS) {
  for (const speed of SPEEDS) {
    for (const loop of [true, false]) {
      // The ends are reachable in test time only when the recording lasts under ~50 s at this speed
      // (resting: 1800 s, workout: 2700 s, sleep-night: 28800 s). Slower ones are checked by speed only.
      const realSeconds = rec.durationS / speed;
      const reachable = realSeconds <= 50;
      const id = `rec ${rec.name} ${speed}x ${loop ? "loop" : "once"}`;
      row(id, rec.device, async ({ page }) => {
        await open(page, `?view=2d&device=${rec.device}&lang=en`);
        await appConnected(page);
        await page.getByTestId("rec-stop").click();
        await page.getByTestId("rec-select").selectOption(rec.name);
        await page.getByTestId("rec-speed").selectOption(String(speed));
        if (loop) await page.getByTestId("rec-loop").check();
        else await page.getByTestId("rec-loop").uncheck();
        await page.getByTestId("rec-play").click();

        // the right recording plays, with the chosen speed and loop
        await expect(page.getByTestId("rec-status")).toContainText(`playing: ${rec.name}`);
        await expect(page.getByTestId("val-recording")).toContainText(rec.name);
        const player = await page.evaluate(() => {
          const h = window.moq1Playground!.host;
          return { name: h.recordingName, speed: h.player?.speed, loop: h.player?.loop, duration: h.snapshot().recording?.duration_s };
        });
        expect(player).toEqual({ name: rec.name, speed, loop, duration: rec.durationS });
        await expect(page.getByTestId("val-recording")).toContainText(`/${m_ss(rec.durationS)}`);

        // the position moves at about the chosen speed (measured inside the page, on its own clock)
        const moved = await page.evaluate(async () => {
          const h = window.moq1Playground!.host;
          const t0 = performance.now();
          const p0 = h.snapshot().recording!.position_s;
          await new Promise((r) => setTimeout(r, 2000));
          return { seconds: (performance.now() - t0) / 1000, delta: h.snapshot().recording!.position_s - p0 };
        });
        const expected = moved.seconds * speed;
        expect(Math.abs(moved.delta - expected), `moved ${moved.delta} s of recording in ${moved.seconds} s at ${speed}x`).toBeLessThanOrEqual(Math.max(0.3, expected * 0.1));
        // what the panel shows follows (whole seconds, drawn once per frame)
        // (read together inside one animation frame: at 60x every 50 ms is 3 s of recording; the
        // limit allows one 250 ms render tick of a busy machine, which is 15 s of recording at 60x)
        const both = await page.evaluate(
          () =>
            new Promise<{ shown: number; now: number }>((resolve) =>
              requestAnimationFrame(() => {
                const text = document.querySelector('[data-testid="val-recording"]')?.textContent ?? "";
                const m = /(\d+):(\d\d)\/(\d+):(\d\d)$/.exec(text.trim());
                resolve({ shown: m ? Number(m[1]) * 60 + Number(m[2]) : -1, now: window.moq1Playground!.host.snapshot().recording!.position_s });
              }),
            ),
        );
        expect(Math.abs(both.shown - both.now), `panel shows ${both.shown} s, twin is at ${both.now} s`).toBeLessThanOrEqual(1.5 + speed * 0.25);

        // the app shows the recording's heart rate: always inside the recording's own range
        await expect
          .poll(async () => Number(await app(page).getByTestId("live-hr").textContent()), { timeout: STREAM_WAIT_MS })
          .toBeGreaterThanOrEqual(rec.hr[0]);
        expect(Number(await app(page).getByTestId("live-hr").textContent())).toBeLessThanOrEqual(rec.hr[1]);

        if (!reachable) {
          // the end is out of reach in test time (documented in the wiring doc): at least it is not early
          expect((await snap(page)).recording!.finished).toBe(false);
          return;
        }
        if (loop) {
          // the shown position goes back to the start after the end and the playback never finishes
          let previous = (await shownSeconds(page)) ?? 0;
          let wrapped = false;
          const deadline = Date.now() + (realSeconds + 8) * 1000;
          while (Date.now() < deadline && !wrapped) {
            await page.waitForTimeout(500);
            const now2 = (await shownSeconds(page)) ?? 0;
            if (now2 < previous) wrapped = true;
            previous = now2;
          }
          expect(wrapped, "the position wrapped to the start").toBe(true);
          expect((await snap(page)).recording!.finished).toBe(false);
          await expect(page.getByTestId("rec-status")).toContainText(`playing: ${rec.name}`);
        } else {
          await expect.poll(async () => (await snap(page)).recording?.finished, { timeout: (realSeconds + 10) * 1000 }).toBe(true);
          const end = (await snap(page)).recording!;
          expect(end.position_s).toBe(rec.durationS);
          await expect(page.getByTestId("rec-status")).toContainText(`finished: ${rec.name}`);
          await expect(page.getByTestId("val-recording")).toContainText(`${m_ss(rec.durationS)}/${m_ss(rec.durationS)}`);
          await expect(page.getByTestId("rec-stop")).toBeEnabled();
        }
      }, reachable ? Math.ceil(realSeconds + 40) * 1000 : undefined);
    }
  }
}

for (const device of DEVICES) {
  row("rec-stop", device, async ({ page }) => {
    await open(page, `?view=2d&device=${device}&lang=en`);
    await expect(page.getByTestId("val-recording")).toContainText("resting");
    await page.getByTestId("rec-stop").click();
    expect((await snap(page)).recording).toBeNull();
    await expect(page.getByTestId("rec-status")).toContainText("no recording");
    await expect(page.getByTestId("val-recording")).toHaveText("none");
    await expect(page.getByTestId("rec-stop")).toBeDisabled();
  });
}

// ----------------------------------------------------------------------------- device switch and language

row("device-select", null, async ({ page }) => {
  await open(page, "?view=2d&lang=en");
  await appConnected(page);
  const recordingsOf = (page: Page) => page.getByTestId("rec-select").locator("option");
  await expect(recordingsOf(page)).toHaveText(["resting", "sleep-night", "workout"]);
  for (const [from, to, names] of [
    ["band-qc-01", "ring-qc-01", ["resting"]],
    ["ring-qc-01", "band-qc-01", ["resting", "sleep-night", "workout"]],
  ] as const) {
    // the old twin must stop: nothing new is logged on it after the switch
    await page.evaluate(() => {
      (window as unknown as { __old: unknown }).__old = window.moq1Playground!.host;
    });
    await page.getByTestId("device-select").selectOption(to);
    await expect.poll(() => page.evaluate(() => window.moq1Playground?.deviceId)).toBe(to);
    expect((await snap(page)).device).toBe(to);
    await expect(recordingsOf(page)).toHaveText(names as unknown as string[]);
    await expect(page.locator('[data-testid="view"] svg.mq-svg')).toHaveAttribute("aria-label", to.startsWith("ring") ? "ring" : /band|tracker|wristband/i);
    await appConnected(page);
    await expect(app(page).getByTestId("device-id")).toContainText(to);
    expect(new URL(page.url()).searchParams.get("device")).toBe(to);
    const total = () => page.evaluate(() => (window as unknown as { __old: { twin: { log: { total: number } } } }).__old.twin.log.total);
    const before = await total();
    await page.waitForTimeout(700);
    expect(await total(), `the ${from} twin went on after the switch`).toBe(before);
    // the controls drive the new twin and the app shows it
    await slider(page, "heart_rate").fill("97");
    await expect(app(page).getByTestId("live-hr")).toHaveText("97", { timeout: STREAM_WAIT_MS });
    expect((await snap(page)).device).toBe(to);
  }
});

const LANGS = {
  en: { html: "en", play: "play", connected: "connected", live: "live" },
  pt: { html: "pt-BR", play: "reproduzir", connected: "conectado", live: "ao vivo" },
  es: { html: "es", play: "reproducir", connected: "conectado", live: "en vivo" },
  fr: { html: "fr", play: "lire", connected: "connecté", live: "en direct" },
} as const;
type Lang = keyof typeof LANGS;

async function langShown(page: Page, lang: Lang): Promise<void> {
  const L = LANGS[lang];
  await expect(page.locator("html")).toHaveAttribute("lang", L.html);
  await expect(page.getByTestId("rec-play")).toHaveText(L.play);
  await expect(app(page).locator("html")).toHaveAttribute("lang", L.html);
  await expect(app(page).getByTestId("link-status")).toHaveText(L.connected);
  await expect(app(page).getByTestId("tab-live")).toHaveText(L.live);
  expect(new URL(page.url()).searchParams.get("lang")).toBe(lang);
}

for (const lang of Object.keys(LANGS) as Lang[]) {
  row(`lang ${lang}`, null, async ({ page }) => {
    // at load, through ?lang=
    await open(page, `?view=2d&lang=${lang}`);
    await appConnected(page);
    await langShown(page, lang);
    // by the switch, from the previous language of the cycle en -> pt -> es -> fr -> en
    const order: Lang[] = ["en", "pt", "es", "fr"];
    const previous = order[(order.indexOf(lang) + order.length - 1) % order.length]!;
    await open(page, `?view=2d&lang=${previous}`);
    await appConnected(page);
    const m = await mark(page);
    await page.getByTestId("lang-switch").click();
    await langShown(page, lang);
    // the app was not reconnected: no new start-up reads, the link stayed up
    await page.waitForTimeout(500);
    expect((await recordsSince(page, m)).some((r) => r.command === "set_time")).toBe(false);
    await appConnected(page);
  });
}

// ----------------------------------------------------------------------------- app -> device

for (const device of DEVICES) {
  row("app-measure-spo2", device, async ({ page }) => {
    // the same flow as slider-spo2, started from the app: see measureRow
    const codec = await start(page, device);
    const m = await mark(page);
    await app(page).getByTestId("measure-spo2").click();
    await expect(app(page).getByTestId("live-spo2")).not.toHaveText("--", { timeout: STREAM_WAIT_MS });
    const answer = await waitPacket(page, codec, m, "spo2 answer", (p) => isOut("realtime_start")(p) && p.fields.data_type === "spo2");
    expect(answer.fields.error_code).toBe("ok");
    expect(await app(page).getByTestId("live-spo2").textContent()).toBe(String((await snap(page)).spo2));
    await expect(app(page).getByTestId("measure-spo2")).toBeEnabled();
  });

  row("app-measure-hrv", device, async ({ page }) => {
    const codec = await start(page, device);
    const m = await mark(page);
    await app(page).getByTestId("measure-hrv").click();
    await expect(app(page).getByTestId("live-hrv")).not.toHaveText("--", { timeout: STREAM_WAIT_MS });
    const answer = await waitPacket(page, codec, m, "hrv answer", (p) => isOut("realtime_start")(p) && p.fields.data_type === "hrv");
    expect(answer.fields.error_code).toBe("ok");
    // raw value, no unit: the spec does not state one
    expect(await app(page).getByTestId("live-hrv").textContent()).toBe(String((await snap(page)).hrv));
    // the app's spec-confidence line says what the spec leaves open: the unit and the timing
    // the capability label reads vendor-doc, but the error codes inside the answer are unknown: said too
    await expect(app(page).getByTestId("live-confidence")).toContainText("realtime_start.response.error_code");
    await expect(app(page).getByTestId("live-confidence")).toContainText("does not say how long a measurement takes");
  });

  row("app-workout", device, async ({ page }) => {
    const codec = await start(page, device);
    const maxHr = JSON.parse(fs.readFileSync(path.join(REPO, "apps/whitelabel-web/public/brand.json"), "utf8")).workout.maxHr as number;
    const zoneOf = (hr: number) => [50, 60, 70, 80, 90].filter((p) => hr >= Math.round((maxHr * p) / 100)).length;
    await slider(page, "steps").fill("1000");
    await slider(page, "heart_rate").fill("150"); // also ends the recording, so every reading below is the slider's
    await expect(app(page).getByTestId("live-steps")).toHaveText(fmtEn(1000), { timeout: 6000 });
    await expect(app(page).getByTestId("live-hr")).toHaveText("150", { timeout: STREAM_WAIT_MS });
    await app(page).getByTestId("tab-workouts").click();
    const m = await mark(page);
    await app(page).getByTestId("workout-start").click();
    await expect(app(page).getByTestId("workout-elapsed")).toBeVisible();
    const started = await waitPacket(page, codec, m, "realtime_start heart_rate by the workout", (p) => p.dir === "in" && p.command === "realtime_start" && p.fields.data_type === "heart_rate");
    expect(started.hex).toBe(hexOf(codec.encodeRequest("realtime_start", { data_type: "heart_rate", action: "start" })));
    for (const hr of [150, 160]) {
      await slider(page, "heart_rate").fill(String(hr));
      await expect(app(page).getByTestId("workout-hr")).toHaveText(String(hr), { timeout: STREAM_WAIT_MS });
      await expect(app(page).getByTestId("workout-zone")).toHaveAttribute("data-zone", String(zoneOf(hr)));
    }
    await slider(page, "steps").fill("1500");
    await waitPacket(page, codec, m, "live_activity 1500", (p) => isOut("device_report", "live_activity")(p) && p.fields.steps === 1500, 6000);
    // keep-alive: sent on the app's own period (10 s in brand.json); the spec gives no period
    const keepalive = await waitPacket(page, codec, m, "realtime_keepalive", (p) => p.dir === "in" && p.command === "realtime_keepalive", 14_000);
    expect(keepalive.hex).toBe(hexOf(codec.encodeRequest("realtime_keepalive")));
    await app(page).getByTestId("workout-stop").click();
    await expect(app(page).getByTestId("workout-summary")).toBeVisible();
    await expect(app(page).getByTestId("summary-max-hr")).toHaveText("160");
    const avg = Number(await app(page).getByTestId("summary-avg-hr").textContent());
    expect(avg).toBeGreaterThanOrEqual(150);
    expect(avg).toBeLessThanOrEqual(160);
    await expect(app(page).getByTestId("summary-steps")).toHaveText(fmtEn(500));
    const stop = await waitPacket(page, codec, m, "realtime_stop heart_rate by the workout", (p) => p.dir === "in" && p.command === "realtime_stop" && p.fields.data_type === "heart_rate");
    expect(stop.hex).toBe(hexOf(codec.encodeRequest("realtime_stop", { data_type: "heart_rate" })));
  }, 90_000);

  row("app-sleep-sync", device, async ({ page }) => {
    const codec = await start(page, device);
    const m = await mark(page);
    await app(page).getByTestId("tab-sleep").click(); // opening Sleep reads the log
    const asked = await waitPacket(page, codec, m, "sleep_history request", (p) => p.dir === "in" && p.command === "sleep_history");
    expect(asked.hex).toBe(hexOf(codec.encodeRequest("sleep_history")));
    const answer = await waitPacket(page, codec, m, "sleep_history answer", isOut("sleep_history"));
    const days = answer.fields.days as { sleep_start: number; sleep_end: number }[];
    expect(days.length).toBe(Number(answer.fields.day_count));
    expect(days.length).toBeGreaterThan(0);
    await expect(app(page).getByTestId("sleep-night")).toHaveCount(days.length);
    const first = app(page).getByTestId("sleep-night").first();
    await expect(first).toContainText(`${clock(days[0]!.sleep_start)} to ${clock(days[0]!.sleep_end)}`);
    // the history tab keeps what was synced (in the page unless the user opted in to saving)
    await app(page).getByTestId("tab-history").click();
    await expect(app(page).getByTestId("history-sleep")).toHaveCount(days.length);
    // the refresh button asks again
    await app(page).getByTestId("tab-sleep").click();
    const m2 = await mark(page);
    await app(page).getByTestId("sleep-refresh").click();
    await waitPacket(page, codec, m2, "second sleep_history request", (p) => p.dir === "in" && p.command === "sleep_history");
  });

  // history sync: the app reads only sleep_history from the band; steps, heart-rate, HRV and SpO2
  // history have no screen. Checked with a direct request through the twin: the twin answers,
  // the app does not show it (not in the app).
  row("app-history-sync", device, async ({ page }) => {
    const codec = await start(page, device);
    const m = await mark(page);
    await page.evaluate((bytes) => {
      const h = window.moq1Playground!.host;
      h.write(h.uartWriteUuid(), bytes);
    }, Array.from(codec.encodeRequest("steps_history", { day_offset: 0 })));
    await waitPacket(page, codec, m, "steps_history answer", isOut("steps_history"));
    await expect(app(page).getByTestId("tab-history")).toBeVisible(); // the tab shows the app's saved items only
    await expect(app(page).getByTestId("history-empty")).toHaveCount(0);
  });

  // find device: no button in the app. The command is sent by a direct write and the panel shows it.
  row("app-find-device", device, async ({ page }) => {
    const codec = await start(page, device);
    await expect(app(page).getByTestId("find-device")).toHaveCount(0);
    const m = await mark(page);
    await page.evaluate((bytes) => {
      const h = window.moq1Playground!.host;
      h.write(h.uartWriteUuid(), bytes);
    }, Array.from(codec.encodeRequest("find_device")));
    const sent = (await packetsSince(page, codec, m)).find((p) => p.dir === "in" && p.command === "find_device");
    expect(sent?.hex).toBe(hexOf(codec.encodeRequest("find_device")));
    await expect(page.getByTestId("find-device")).toContainText("find device");
    // spec: no answer
    expect((await packetsSince(page, codec, m)).some((p) => p.dir === "out" && p.command === "find_device")).toBe(false);
  });
}
