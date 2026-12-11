// The real-band mode (Web Bluetooth) with no radio: a mocked navigator.bluetooth whose one "nearby
// device" is the page's own twin (window.moq1Playground.host). The panel's whole path runs: the toggle,
// the permission text, the browser chooser (mocked), GATT connect, services, notifications, the SDK
// codec, the values, the studio following them, and disconnect. CI never touches a radio.

import { expect, test, type Page } from "@playwright/test";

interface MockOptions {
  name?: string;
  /** requestDevice rejects with an error of this name. */
  reject?: string;
  /** Leave Web Bluetooth out of the browser altogether. */
  absent?: boolean;
  /** Which 16-bit service the unit advertises: FE00 (band, the default) or FEE7 (ring). */
  advertise?: "band" | "ring";
}

/** Runs in the page before its scripts. */
function installMock(opts: MockOptions): void {
  const w = window as unknown as Record<string, unknown> & { moq1Playground?: { host: TwinLike } };
  interface TwinLike {
    write(uuid: string, data: ArrayLike<number>): void;
    read(uuid: string): ArrayLike<number>;
    addNotifyListener(fn: (out: { charUuid: string; data: ArrayLike<number> }) => void): void;
    removeNotifyListener(fn: (out: { charUuid: string; data: ArrayLike<number> }) => void): void;
  }
  if (opts.absent) {
    Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => undefined });
    return;
  }
  const err = (name: string) => Object.assign(new Error(name), { name });
  const listeners = new Map<string, ((ev: { target: unknown }) => void)[]>();
  const chars = new Map<string, Record<string, unknown>>();
  const gone: (() => void)[] = [];
  const requests: unknown[] = [];
  const log: string[] = [];
  let connected = false;
  let host: TwinLike | null = null;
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
  const twin = (): TwinLike => {
    const now = w.moq1Playground?.host;
    if (!now) throw err("NetworkError");
    if (now !== host) {
      host?.removeNotifyListener(onNotify);
      host = now;
      host.addNotifyListener(onNotify);
    }
    return host;
  };
  const characteristic = (uuid: string) => {
    let ch = chars.get(uuid);
    if (ch) return ch;
    ch = {
      properties: { writeWithoutResponse: false },
      readValue: async () => {
        if (!connected) throw err("NetworkError");
        const bytes = Uint8Array.from(twin().read(uuid));
        return new DataView(bytes.buffer);
      },
      writeValueWithResponse: async (value: Uint8Array) => {
        if (!connected) throw err("NetworkError");
        log.push(uuid);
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
    // like the browser: only a service declared as optional (or in the filter) may be opened; the
    // unit itself holds the platform, big-data and device-information services
    getPrimaryService: async (uuid: string) => {
      const declared = new Set(
        (requests as { optionalServices?: string[] }[]).flatMap((r) => r.optionalServices ?? []).map((s) => s.toLowerCase()),
      );
      if (!declared.has(uuid.toLowerCase())) throw err("SecurityError");
      return { getCharacteristic: async (c: string) => characteristic(c.toLowerCase()) };
    },
  };
  // What a real unit advertises (seen on hardware): manufacturer data, company 0x1234, payload starting
  // fe e7, and a 16-bit service: FE00 for a band, FEE7 for a ring. Never the platform service.
  const base = "-0000-1000-8000-00805f9b34fb";
  const advUuids = [(opts.advertise === "ring" ? "0000fee7" : "0000fe00") + base];
  const advPrefix = [0xfe, 0xe7];
  const fits = (filter: Record<string, unknown>): boolean => {
    const svc = filter.services as string[] | undefined;
    if (svc) return svc.every((s) => advUuids.includes(s.toLowerCase()));
    const mfr = (filter.manufacturerData as { companyIdentifier: number; dataPrefix: ArrayLike<number> }[] | undefined) ?? [];
    return mfr.some((m) => m.companyIdentifier === 0x1234 && Array.from(m.dataPrefix).every((x, i) => advPrefix[i] === x));
  };
  const device = {
    name: opts.name ?? "XX_AD96", // a made-up prefix and a real stand suffix
    gatt: server,
    addEventListener: (_t: string, fn: () => void) => gone.push(fn),
    removeEventListener: (_t: string, fn: () => void) => {
      const i = gone.indexOf(fn);
      if (i >= 0) gone.splice(i, 1);
    },
  };
  const bluetooth = {
    requestDevice: async (options: unknown) => {
      // kept as plain data (byte arrays become number arrays) so the tests can read them back
      requests.push(JSON.parse(JSON.stringify(options, (_k, v: unknown) => (v instanceof Uint8Array ? Array.from(v) : v))));
      if (opts.reject) throw err(opts.reject);
      // like the browser's chooser: the unit is listed only when its advertisement fits one filter
      const filters = (options as { filters?: Record<string, unknown>[] }).filters;
      if (filters && !filters.some(fits)) throw err("NotFoundError");
      return device;
    },
    getAvailability: async () => true,
  };
  Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => bluetooth });
  w.__bt = {
    requests,
    log,
    connected: () => connected,
    drop: () => {
      connected = false;
      for (const fn of [...gone]) fn();
    },
  };
}

async function ready(page: Page, mock: MockOptions = {}, url = "/playground/?view=2d&lang=en"): Promise<void> {
  await page.addInitScript(installMock, mock);
  await page.goto(url);
  await expect(page.getByTestId("view")).toHaveAttribute("data-view", /^(2d|3d)$/);
  await expect.poll(() => page.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
}

async function connect(page: Page): Promise<void> {
  await page.getByTestId("real-toggle").click();
  await expect(page.getByTestId("real-band")).toBeVisible();
  await page.getByTestId("real-connect").click();
  // the friendly name from the stand name map, never the advertised name
  await expect(page.getByTestId("real-status")).toHaveText("connected to moq1 band 1");
  await expect(page.getByTestId("real-band")).not.toContainText("XX_AD96");
}

test.describe("real band mode", () => {
  test("is hidden where the browser has no web bluetooth, and [R] does nothing", async ({ page }) => {
    await ready(page, { absent: true });
    await expect(page.getByTestId("real-toggle")).toBeHidden();
    await page.keyboard.press("r");
    await expect(page.getByTestId("real-root")).toBeHidden();
    await expect(page.getByTestId("real-band")).toHaveCount(0);
  });

  test("the toggle shows what the page reads and where it goes before anything is asked", async ({ page }) => {
    await ready(page);
    const toggle = page.getByTestId("real-toggle");
    await expect(toggle).toBeVisible();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("real-permission")).toBeVisible();
    await expect(page.getByTestId("real-reads")).toContainText("live heart rate");
    await expect(page.getByTestId("real-stays")).toContainText("nothing sent");
    await expect(page.getByTestId("real-confidence")).toContainText("verified");
    // nothing asked yet: the chooser opens only on the connect click
    expect(await page.evaluate(() => (window as unknown as { __bt: { requests: unknown[] } }).__bt.requests.length)).toBe(0);
    // the twin side is untouched
    await expect(page.getByTestId("values")).toBeVisible();
    await page.keyboard.press("r");
    await expect(page.getByTestId("real-root")).toBeHidden();
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
  });

  test("connects through the mocked chooser with the spec's scan filter and reads through the SDK codec", async ({ page }) => {
    await ready(page);
    await connect(page);
    const asked = await page.evaluate(() => (window as unknown as { __bt: { requests: unknown[] } }).__bt.requests[0]);
    // the platform service (the twin), the manufacturer data and both 16-bit services (real units); the
    // mock lists the unit only through the last three, as a real one is
    expect(asked).toEqual({
      filters: [
        { services: ["6e40fff0-b5a3-f393-e0a9-e50e24dcca9e"] },
        { manufacturerData: [{ companyIdentifier: 0x1234, dataPrefix: [0xfe, 0xe7] }] },
        { services: ["0000fe00-0000-1000-8000-00805f9b34fb"] },
        { services: ["0000fee7-0000-1000-8000-00805f9b34fb"] },
      ],
      optionalServices: expect.arrayContaining([
        "6e40fff0-b5a3-f393-e0a9-e50e24dcca9e",
        expect.stringMatching(/^de5bf728/),
        expect.stringMatching(/^0000180a/),
      ]),
    });
    await expect(page.getByTestId("real-spec")).toContainText("band-qc-01");
    await expect(page.getByTestId("real-permission")).toBeHidden();
    await expect(page.getByTestId("real-battery")).toHaveText(/^\d+%$/);
    await expect(page.getByTestId("real-firmware")).not.toHaveText("not read yet");
    await expect(page.getByTestId("real-link")).toHaveText("up");
    await expect(page.getByTestId("real-hr")).toHaveText(/^\d+ bpm$/);

    // a value set on the twin arrives over the (mocked) radio, decoded by the SDK codec
    await page.getByTestId("slider-heart_rate").fill("123");
    await expect(page.getByTestId("real-hr")).toHaveText("123 bpm");
    await page.getByTestId("fault-not_worn").click();
    await expect(page.getByTestId("real-hr")).toHaveText("not worn");
    await expect(page.getByTestId("real-worn")).toHaveText("no");
  });

  test("a ring that advertises the ring service is found by the same options and read through the SDK codec", async ({ page }) => {
    await ready(page, { advertise: "ring", name: "XX_B65A" });
    await page.getByTestId("device-select").selectOption("ring-qc-01");
    await page.getByTestId("real-toggle").click();
    await page.getByTestId("real-connect").click();
    await expect(page.getByTestId("real-status")).toHaveText("connected to moq1 ring 1");
    await expect(page.getByTestId("real-spec")).toContainText("ring-qc-01");
    await expect(page.getByTestId("real-battery")).toHaveText(/^\d+%$/);
  });

  test("the studio preview follows the real band, and lets go on disconnect", async ({ page }) => {
    await ready(page);
    await connect(page);
    await expect(page.getByTestId("studio")).toBeVisible(); // the studio is the app side: nothing to open
    await expect(page.getByTestId("st-live-note")).toBeVisible();
    await page.getByTestId("real-follow").uncheck();
    await expect(page.getByTestId("st-live-note")).toBeHidden();
    await page.getByTestId("real-follow").check();
    await expect(page.getByTestId("st-live-note")).toBeVisible();
    await page.getByTestId("real-disconnect").click();
    await expect(page.getByTestId("real-status")).toHaveText("disconnected. nothing was kept.");
    await expect(page.getByTestId("st-live-note")).toBeHidden();
    await expect(page.getByTestId("real-permission")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __bt: { connected(): boolean } }).__bt.connected())).toBe(false);
  });

  test("a dropped link comes back on its own", async ({ page }) => {
    await ready(page);
    await connect(page);
    await page.evaluate(() => (window as unknown as { __bt: { drop(): void } }).__bt.drop());
    await expect(page.getByTestId("real-status")).toContainText("trying again");
    await expect(page.getByTestId("real-link")).toHaveText("down");
    await expect(page.getByTestId("real-status")).toHaveText("connected to moq1 band 1", { timeout: 10_000 });
    await expect(page.getByTestId("real-link")).toHaveText("up");
  });

  test("a closed chooser and a refused permission are explained", async ({ page }) => {
    await ready(page, { reject: "NotFoundError" });
    await page.getByTestId("real-toggle").click();
    await page.getByTestId("real-connect").click();
    await expect(page.getByTestId("real-status")).toHaveText("no device picked. nothing was read.");
    await expect(page.getByTestId("real-connect")).toBeEnabled();
  });

  test("permission refused", async ({ page }) => {
    await ready(page, { reject: "SecurityError" });
    await page.getByTestId("real-toggle").click();
    await page.getByTestId("real-connect").click();
    await expect(page.getByTestId("real-status")).toContainText("did not allow bluetooth");
  });

  test("'list every nearby device' asks for every device with the spec's services", async ({ page }) => {
    await ready(page);
    await page.getByTestId("real-toggle").click();
    await page.getByTestId("real-all-devices").check();
    await page.getByTestId("real-connect").click();
    await expect(page.getByTestId("real-status")).toHaveText("connected to moq1 band 1");
    const asked = await page.evaluate(
      () => (window as unknown as { __bt: { requests: { acceptAllDevices?: boolean; optionalServices: string[] }[] } }).__bt.requests[0],
    );
    expect(asked?.acceptAllDevices).toBe(true);
    expect(asked?.optionalServices).toContain("6e40fff0-b5a3-f393-e0a9-e50e24dcca9e");
  });

  test("switching the device or closing the panel lets the band go", async ({ page }) => {
    await ready(page);
    await connect(page);
    await page.getByTestId("device-select").selectOption("ring-qc-01");
    await expect(page.getByTestId("real-connect")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __bt: { connected(): boolean } }).__bt.connected())).toBe(false);
    await expect(page.getByTestId("real-band")).toContainText("ring-qc-01");
    await page.getByTestId("real-close").click();
    await expect(page.getByTestId("real-root")).toBeHidden();
    await expect(page.getByTestId("real-toggle")).toBeFocused();
  });

  for (const [lang, heading, toggle] of [
    ["pt", "pulseira real", "pulseira real"],
    ["es", "pulsera real", "pulsera real"],
    ["fr", "bracelet réel", "bracelet réel"],
  ] as const) {
    test(`speaks ${lang}`, async ({ page }) => {
      await ready(page, {}, `/playground/?view=2d&lang=${lang}`);
      await expect(page.getByTestId("real-toggle")).toContainText(toggle);
      await page.getByTestId("real-toggle").click();
      await expect(page.getByTestId("real-band").locator("h2")).toHaveText(heading);
      await expect(page.getByTestId("real-connect")).not.toHaveText("connect a real band");
    });
  }

  test("the language switch relabels an open panel; no CSP violation and no other origin", async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (m) => {
      if (m.type() === "error" && /Content Security Policy|Refused/.test(m.text())) problems.push(m.text());
    });
    page.on("request", (r) => {
      if (!r.url().startsWith("http://127.0.0.1")) problems.push(r.url());
    });
    await ready(page);
    await connect(page);
    await page.getByTestId("lang-switch").click();
    await expect(page.getByTestId("real-band").locator("h2")).toHaveText("pulseira real");
    await expect(page.getByTestId("real-status")).toHaveText("conectado a moq1 band 1");
    expect(problems).toEqual([]);
  });
});
