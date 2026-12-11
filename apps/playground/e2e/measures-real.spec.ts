// The measurements panel while a real unit is connected: it reads the settings and writes nothing.
// The "unit" is the page's own twin behind a mocked navigator.bluetooth (a reduced copy of the mock in
// realband.spec.ts), so CI never touches a radio; the mock keeps the bytes of every write it gets.

import { expect, test } from "@playwright/test";

/** Runs in the page before its scripts: a ring that is the page's twin. */
function installMock(): void {
  const w = window as unknown as Record<string, unknown> & {
    moq1Playground?: {
      host: {
        write(uuid: string, data: ArrayLike<number>): void;
        read(uuid: string): ArrayLike<number>;
        addNotifyListener(fn: (out: { charUuid: string; data: ArrayLike<number> }) => void): void;
        removeNotifyListener(fn: (out: { charUuid: string; data: ArrayLike<number> }) => void): void;
      };
    };
  };
  const err = (name: string) => Object.assign(new Error(name), { name });
  const listeners = new Map<string, ((ev: { target: unknown }) => void)[]>();
  const chars = new Map<string, Record<string, unknown>>();
  const written: number[][] = [];
  let connected = false;
  let hooked: unknown = null;
  const onNotify = (out: { charUuid: string; data: ArrayLike<number> }) => {
    if (!connected) return;
    const uuid = out.charUuid.toLowerCase();
    const data = Uint8Array.from(out.data);
    queueMicrotask(() => {
      const ch = chars.get(uuid);
      if (!ch || !connected) return;
      ch.value = new DataView(data.buffer);
      for (const fn of listeners.get(uuid) ?? []) fn({ target: ch });
    });
  };
  const twin = () => {
    const now = w.moq1Playground?.host;
    if (!now) throw err("NetworkError");
    if (now !== hooked) {
      (hooked as typeof now | null)?.removeNotifyListener(onNotify);
      hooked = now;
      now.addNotifyListener(onNotify);
    }
    return now;
  };
  const characteristic = (uuid: string) => {
    let ch = chars.get(uuid);
    if (ch) return ch;
    ch = {
      properties: { writeWithoutResponse: false },
      readValue: async () => new DataView(Uint8Array.from(twin().read(uuid)).buffer),
      writeValueWithResponse: async (value: Uint8Array) => {
        if (!connected) throw err("NetworkError");
        written.push(Array.from(value));
        twin().write(uuid, Uint8Array.from(value));
      },
      startNotifications: async () => undefined,
      addEventListener: (_t: string, fn: (ev: { target: unknown }) => void) => {
        listeners.set(uuid, [...(listeners.get(uuid) ?? []), fn]);
      },
    };
    chars.set(uuid, ch);
    return ch;
  };
  const server = {
    get connected() {
      return connected;
    },
    connect: async () => {
      twin();
      connected = true;
      return server;
    },
    disconnect: () => {
      connected = false;
    },
    getPrimaryService: async () => ({ getCharacteristic: async (c: string) => characteristic(c.toLowerCase()) }),
  };
  // a ring advertises the 16-bit service FEE7 and manufacturer data (company 0x1234, payload fe e7)
  const advUuid = "0000fee7-0000-1000-8000-00805f9b34fb";
  const fits = (f: Record<string, unknown>): boolean => {
    const svc = f.services as string[] | undefined;
    if (svc && !svc.every((s) => s.toLowerCase() === advUuid)) return false;
    return Boolean(svc || f.manufacturerData);
  };
  const device = {
    id: "unit-1",
    name: "XX_ZZ99", // a made-up prefix and a suffix that is not in the stand's name map
    gatt: server,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  const bluetooth = {
    requestDevice: async (options: { filters?: Record<string, unknown>[] }) => {
      if (options.filters && !options.filters.some(fits)) throw err("NotFoundError");
      return device;
    },
    getAvailability: async () => true,
  };
  Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => bluetooth });
  w.__written = written;
}

test("with a unit connected the panel reads its settings and writes nothing", async ({ page }) => {
  await page.addInitScript(installMock);
  await page.goto("/playground/?device=ring-qc-01&view=2d&lang=en");
  await expect.poll(() => page.evaluate(() => Boolean((window as unknown as { moq1Playground?: unknown }).moq1Playground))).toBe(true);
  await page.getByTestId("real-toggle").click();
  await page.getByTestId("real-connect").click();
  await expect(page.getByTestId("real-link")).toHaveText("up", { timeout: 20_000 });
  await expect(page.getByTestId("real-spec")).toContainText("ring-qc-01");
  // the connect itself wrote its start-up requests; from here on, count what the panel sends
  const before = await page.evaluate(() => (window as unknown as { __written: number[][] }).__written.length);
  await page.keyboard.press("m");
  await expect(page.getByTestId("measures-mode")).toContainText("real device: settings are read from the unit, nothing is written.");
  await expect(page.getByTestId("measures-real-readonly")).toHaveText("writing to a real device is not checked yet");
  await expect(page.getByTestId("measure-stress-status")).toContainText("read back: on");
  await expect(page.getByTestId("measure-heart_rate-status")).toContainText("read back: on");
  await expect(page.getByTestId("measure-stress-switch")).toBeDisabled();
  await expect(page.getByTestId("measure-heart_rate-interval")).toBeDisabled();
  const sent = await page.evaluate((from) => {
    const host = (window as unknown as { moq1Playground: { host: { twin: { log: { records: { direction: string; command: string | null; summary: string }[] } } } } }).moq1Playground.host;
    const wrote = (window as unknown as { __written: number[][] }).__written.length - from;
    const rows = host.twin.log.records.filter((r) => r.direction === "in" && /_settings$/.test(r.command ?? "")).map((r) => r.summary);
    return { rows, wrote };
  }, before);
  expect(sent.rows.length).toBeGreaterThan(0); // it did ask for the settings
  expect(sent.wrote).toBeGreaterThan(0); // and those requests went through the mocked radio
  // the twin decoded every settings request the unit got: all of them are reads
  for (const row of sent.rows) expect(row, row).toMatch(/action='?read/);
  expect(sent.rows.filter((r) => /write/.test(r))).toEqual([]);
  // and the unit's own state did not change
  const held = await page.evaluate(() => {
    const host = (window as unknown as { moq1Playground: { host: { twin: { state: { stress_auto: boolean; hrv_auto: boolean; spo2_auto: boolean } } } } }).moq1Playground.host;
    const s = host.twin.state;
    return [s.stress_auto, s.hrv_auto, s.spo2_auto];
  });
  expect(held).toEqual([true, true, true]);
  // leaving the unit puts the panel back on the twin, where the switch works again
  await page.getByTestId("real-toggle").click();
  await expect(page.getByTestId("measures-mode")).toContainText("twin:");
  await expect(page.getByTestId("measure-stress-switch")).toBeEnabled();
});
