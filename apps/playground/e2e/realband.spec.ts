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
  /** Fake device-information texts (they hold a made-up model code, as real units do). */
  firmware?: string;
  hardware?: string;
  /** The unit answers watchAdvertisements with its advertisement (not in every browser). */
  watch?: boolean;
  /** getDevices exists: it lists the unit (`known`), nothing (`knownEmpty`). */
  known?: boolean;
  knownEmpty?: boolean;
  /** The remembered unit's GATT connect fails (it is not reachable). */
  knownFails?: boolean;
}

/** Runs in the page before its scripts. */
function installMock(opts: MockOptions): void {
  const w = window as unknown as Record<string, unknown> & { moq1Playground?: { host: TwinLike } };
  interface TwinLike {
    snapshot(): { firmware: string; hardware: string };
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
  // the "unit" is the page's own twin, which a device switch replaces: wait for the new one (a real
  // unit does not go away when the page's twin is swapped)
  const twinReady = async (): Promise<TwinLike> => {
    for (let i = 0; i < 100 && !w.moq1Playground?.host; i++) await new Promise((r) => setTimeout(r, 50));
    return twin();
  };
  const characteristic = (uuid: string) => {
    let ch = chars.get(uuid);
    if (ch) return ch;
    ch = {
      properties: { writeWithoutResponse: false },
      readValue: async () => {
        if (!connected) throw err("NetworkError");
        const host = await twinReady();
        let bytes = Uint8Array.from(host.read(uuid));
        // the unit's version texts hold a model code: swap in the fake ones for the two texts
        const text = new TextDecoder().decode(bytes);
        const snap = host.snapshot();
        if (opts.firmware !== undefined && text === snap.firmware) bytes = new TextEncoder().encode(opts.firmware);
        else if (opts.hardware !== undefined && text === snap.hardware) bytes = new TextEncoder().encode(opts.hardware);
        return new DataView(bytes.buffer);
      },
      writeValueWithResponse: async (value: Uint8Array) => {
        if (!connected) throw err("NetworkError");
        log.push(uuid);
        (await twinReady()).write(uuid, Uint8Array.from(value));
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
      if (opts.knownFails && viaKnown) throw err("NetworkError");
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
      // (a device from getDevices keeps the services it was allowed with)
      if (!viaKnown && !declared.has(uuid.toLowerCase())) throw err("SecurityError");
      return { getCharacteristic: async (c: string) => characteristic(c.toLowerCase()) };
    },
  };
  // What a real unit advertises (seen on hardware): manufacturer data, company 0x1234, payload starting
  // fe e7, and a 16-bit service: FE00 for a band, FEE7 for a ring. Never the platform service.
  const base = "-0000-1000-8000-00805f9b34fb";
  const advUuids = [(opts.advertise === "ring" ? "0000fee7" : "0000fe00") + base];
  const advPrefix = [0xfe, 0xe7];
  // like the browser's chooser, every part of one filter has to fit
  const fits = (filter: Record<string, unknown>): boolean => {
    const svc = filter.services as string[] | undefined;
    if (svc && !svc.every((s) => advUuids.includes(s.toLowerCase()))) return false;
    const mfr = filter.manufacturerData as { companyIdentifier: number; dataPrefix: ArrayLike<number> }[] | undefined;
    if (mfr && !mfr.some((m) => m.companyIdentifier === 0x1234 && Array.from(m.dataPrefix).every((x, i) => advPrefix[i] === x))) return false;
    return Boolean(svc || mfr);
  };
  const adListeners: ((ev: unknown) => void)[] = [];
  let viaKnown = false;
  const device: Record<string, unknown> = {
    id: "unit-1",
    name: opts.name ?? "XX_AD96", // a made-up prefix and a real stand suffix
    gatt: server,
    addEventListener: (t: string, fn: (ev: unknown) => void) => {
      if (t === "advertisementreceived") adListeners.push(fn);
      else gone.push(fn as () => void);
    },
    removeEventListener: (t: string, fn: (ev: unknown) => void) => {
      const list = (t === "advertisementreceived" ? adListeners : gone) as unknown[];
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    },
  };
  if (opts.watch) {
    device.watchAdvertisements = async () => {
      queueMicrotask(() => {
        for (const fn of [...adListeners]) fn({ uuids: advUuids, manufacturerData: new Map([[0x1234, new DataView(Uint8Array.from(advPrefix.concat([1, 2, 3, 4])).buffer)]]) });
      });
    };
  }
  const bluetooth = {
    requestDevice: async (options: unknown) => {
      // kept as plain data (byte arrays become number arrays) so the tests can read them back
      requests.push(JSON.parse(JSON.stringify(options, (_k, v: unknown) => (v instanceof Uint8Array ? Array.from(v) : v))));
      if (opts.reject) throw err(opts.reject);
      // like the browser's chooser: the unit is listed only when its advertisement fits one filter
      const filters = (options as { filters?: Record<string, unknown>[] }).filters;
      if (filters && !filters.some(fits)) throw err("NotFoundError");
      viaKnown = false;
      return device;
    },
    getAvailability: async () => true,
    ...(opts.known || opts.knownEmpty
      ? {
          // devices this site was allowed before: the unit, when `known`; using one skips the chooser
          getDevices: async () => {
            getDevicesCalls.push(1);
            if (!opts.known) return [];
            viaKnown = true;
            return [device];
          },
        }
      : {}),
  };
  const getDevicesCalls: number[] = [];
  Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => bluetooth });
  w.__bt = {
    requests,
    log,
    getDevicesCalls,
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
    // ONE filter for the picked kind (a band): its 16-bit service AND the manufacturer data, so the
    // chooser lists only bands; the optional services are declared as before
    expect(asked).toEqual({
      filters: [
        { services: ["0000fe00-0000-1000-8000-00805f9b34fb"], manufacturerData: [{ companyIdentifier: 0x1234, dataPrefix: [0xfe, 0xe7] }] },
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
    // the twin's version text has no "v" marker: only the neutral line is shown
    await expect(page.getByTestId("real-firmware")).toHaveText("firmware read from the device");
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
    // the picked kind was already a ring: nothing was switched, and the chooser asked for rings only
    await expect(page.getByTestId("real-switched")).toBeHidden();
    const asked = await page.evaluate(() => (window as unknown as { __bt: { requests: unknown[] } }).__bt.requests[0]);
    expect(asked).toMatchObject({
      filters: [{ services: ["0000fee7-0000-1000-8000-00805f9b34fb"], manufacturerData: [{ companyIdentifier: 0x1234, dataPrefix: [0xfe, 0xe7] }] }],
    });
  });

  test("the chooser of one kind lists only that kind: a band chosen and a ring in range finds nothing, with the fix in words", async ({ page }) => {
    await ready(page, { advertise: "ring", name: "XX_B65A" });
    await page.getByTestId("real-toggle").click();
    await expect(page.getByTestId("real-mouse-hint")).toBeHidden();
    await page.getByTestId("real-connect").click();
    await expect(page.getByTestId("real-status")).toHaveText("no device picked. nothing was read.");
    await expect(page.getByTestId("real-mouse-hint")).toHaveText(
      "no band found. if a mac used this band before, it may hold it as a mouse: turn bluetooth off and on on that mac, or pick the band in the system bluetooth list, then try again.",
    );
    // the escape hatch lists every nearby device, and then the ring is found (and the page follows it)
    await page.getByTestId("real-all-devices").check();
    await page.getByTestId("real-connect").click();
    await expect(page.getByTestId("real-status")).toHaveText("connected to moq1 ring 1");
    await expect(page.getByTestId("real-mouse-hint")).toBeHidden();
  });

  test("labels follow the picked device: band, ring, and the neutral toggle", async ({ page }) => {
    await ready(page);
    await expect(page.getByTestId("real-toggle")).toContainText("real device");
    await page.getByTestId("real-toggle").click();
    await expect(page.getByTestId("real-band").locator("h2")).toHaveText("real band");
    await expect(page.getByTestId("real-connect")).toHaveText("connect a real band");
    await page.getByTestId("device-select").selectOption("ring-qc-01");
    await expect(page.getByTestId("real-band").locator("h2")).toHaveText("real ring");
    await expect(page.getByTestId("real-connect")).toHaveText("connect a real ring");
    await expect(page.getByTestId("real-reads")).toContainText("whether the ring is worn");
    await expect(page.getByTestId("real-reads")).not.toContainText("band is worn");
    await expect(page.getByTestId("real-band")).not.toContainText("your band");
    await page.getByTestId("device-select").selectOption("band-qc-01");
    await expect(page.getByTestId("real-connect")).toHaveText("connect a real band");
  });

  for (const [title, mock, expectedName] of [
    ["the names map says it is a ring", { advertise: "ring", name: "XX_B65A" }, "moq1 ring 1"],
    ["a name not in the map, but its advertisement says ring", { advertise: "ring", name: "XX_0001", watch: true }, "moq1 ring · 0001"],
  ] as const) {
    test(`spec by kind: band picked, ${title}: the panel and the [D] menu switch to ring-qc-01 and say so`, async ({ page }) => {
      await ready(page, mock);
      await page.getByTestId("real-toggle").click();
      await page.getByTestId("real-all-devices").check(); // the band's chooser would not list a ring
      await page.getByTestId("real-connect").click();
      await expect(page.getByTestId("real-status")).toHaveText(`connected to ${expectedName}`);
      await expect(page.getByTestId("real-switched")).toHaveText("this is a ring: switched to ring-qc-01");
      await expect(page.getByTestId("real-spec")).toContainText("ring-qc-01");
      await expect(page.getByTestId("device-select")).toHaveValue("ring-qc-01");
      await expect(page.getByTestId("real-band").locator("h2")).toHaveText("real ring");
      await expect.poll(() => page.evaluate(() => window.moq1Playground?.deviceId)).toBe("ring-qc-01");
      // still connected: the switch did not let the unit go
      await expect(page.getByTestId("real-link")).toHaveText("up");
      await expect(page.getByTestId("real-battery")).toHaveText(/^\d+%$/);
      expect(await page.evaluate(() => (window as unknown as { __bt: { connected(): boolean } }).__bt.connected())).toBe(true);
    });
  }

  test("spec by kind: the names map wins over the advertisement when both are known", async ({ page }) => {
    // the name is the stand's band; the advertisement says ring: the band spec stays
    await ready(page, { advertise: "ring", name: "XX_AD96", watch: true });
    await page.getByTestId("real-toggle").click();
    await page.getByTestId("real-all-devices").check();
    await page.getByTestId("real-connect").click();
    await expect(page.getByTestId("real-status")).toHaveText("connected to moq1 band 1");
    await expect(page.getByTestId("real-switched")).toBeHidden();
    await expect(page.getByTestId("device-select")).toHaveValue("band-qc-01");
  });

  test("the version texts never reach the page: a neutral line and the version number only", async ({ page }) => {
    const logs: string[] = [];
    page.on("console", (m) => logs.push(m.text()));
    await ready(page, { firmware: "XX99_V2.00.37_240101", hardware: "XX1.2_HW_V1.2.3_240101" });
    await connect(page);
    await expect(page.getByTestId("real-firmware")).toHaveText("firmware read from the device · version 2.00.37");
    await expect(page.getByTestId("real-hardware")).toHaveText("hardware read from the device · version 1.2.3");
    const html = await page.evaluate(() => document.documentElement.outerHTML);
    expect(html).not.toContain("XX99");
    expect(html).not.toContain("XX1.2");
    expect(html).not.toContain("240101");
    expect(logs.join("\n")).not.toContain("XX99");
    // a text with no version number: just that it was read
    const other = await page.context().newPage();
    await other.addInitScript(installMock, { firmware: "XX99_240101", hardware: "XX99_X" });
    await other.goto("/playground/?view=2d&lang=en");
    await expect.poll(() => other.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
    await other.getByTestId("real-toggle").click();
    await other.getByTestId("real-connect").click();
    await expect(other.getByTestId("real-firmware")).toHaveText("firmware read from the device");
    expect(await other.evaluate(() => document.body.innerHTML)).not.toContain("XX99");
  });

  test("today's steps, calories and distance are read once at connect", async ({ page }) => {
    await ready(page);
    await page.evaluate(() => window.moq1Playground?.host.setField("steps", 4321));
    await connect(page);
    await expect(page.getByTestId("real-steps")).toHaveText(/^\d+$/);
    await expect(page.getByTestId("real-calories")).toHaveText(/^\d+ kcal$/);
    await expect(page.getByTestId("real-distance")).toHaveText(/^\d+ m$/);
  });

  test("held as a mouse: a device this site was allowed before is offered, and reconnects with no chooser", async ({ page }) => {
    await ready(page, { known: true });
    await page.getByTestId("real-toggle").click();
    await expect(page.getByTestId("real-reconnect")).toHaveText("reconnect to moq1 band 1");
    await page.getByTestId("real-reconnect").click();
    await expect(page.getByTestId("real-status")).toHaveText("connected to moq1 band 1");
    await expect(page.getByTestId("real-battery")).toHaveText(/^\d+%$/);
    expect(await page.evaluate(() => (window as unknown as { __bt: { requests: unknown[] } }).__bt.requests.length)).toBe(0);
  });

  test("held as a mouse: the offer is for the picked kind only, and the ring's panel offers its own", async ({ page }) => {
    await ready(page, { known: true, name: "XX_B65A", advertise: "ring" });
    await page.getByTestId("real-toggle").click();
    await expect(page.getByTestId("real-reconnect")).toBeHidden(); // a band is picked, the remembered unit is a ring
    await page.getByTestId("device-select").selectOption("ring-qc-01");
    await expect(page.getByTestId("real-reconnect")).toHaveText("reconnect to moq1 ring 1");
  });

  test("held as a mouse: with no getDevices, or nothing remembered, there is no offer and nothing breaks", async ({ page }) => {
    await ready(page); // no getDevices at all
    await page.getByTestId("real-toggle").click();
    await expect(page.getByTestId("real-connect")).toBeEnabled();
    await expect(page.getByTestId("real-reconnect")).toBeHidden();
    const other = await page.context().newPage();
    await other.addInitScript(installMock, { knownEmpty: true });
    await other.goto("/playground/?view=2d&lang=en");
    await expect.poll(() => other.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
    await other.getByTestId("real-toggle").click();
    await expect.poll(() => other.evaluate(() => (window as unknown as { __bt: { getDevicesCalls: number[] } }).__bt.getDevicesCalls.length)).toBeGreaterThan(0);
    await expect(other.getByTestId("real-reconnect")).toBeHidden();
    await expect(other.getByTestId("real-connect")).toBeEnabled();
  });

  test("held as a mouse: a reconnect that fails shows the fix", async ({ page }) => {
    await ready(page, { known: true, knownFails: true });
    await page.getByTestId("real-toggle").click();
    await page.getByTestId("real-reconnect").click();
    await expect(page.getByTestId("real-status")).toContainText("the connection failed");
    await expect(page.getByTestId("real-mouse-hint")).toContainText("it may hold it as a mouse");
    await expect(page.getByTestId("real-connect")).toBeEnabled();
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

  for (const [deviceId, advertise, name, friendly] of [
    ["band-qc-01", "band", "XX_AD96", "moq1 band 1"],
    ["ring-qc-01", "ring", "XX_B65A", "moq1 ring 1"],
  ] as const) {
    test(`${deviceId}: every live heart rate value reaches the studio preview`, async ({ page }) => {
      await ready(page, { advertise, name }, `/playground/?view=2d&lang=en&device=${deviceId}#studio&m=hr.steps`);
      await page.getByTestId("real-toggle").click();
      await page.getByTestId("real-connect").click();
      await expect(page.getByTestId("real-status")).toHaveText(`connected to ${friendly}`);
      const bpm = page.locator('[data-testid="st-modules"] > [data-module="hr"] .moq-w-big');
      await expect(page.getByTestId("real-hr")).toHaveText(/^\d+ bpm$/);
      await expect(bpm).toHaveText(/^\d+$/);
      for (const v of ["123", "88"]) {
        await page.getByTestId("slider-heart_rate").fill(v);
        await expect(page.getByTestId("real-hr")).toHaveText(`${v} bpm`);
        await expect(bpm).toHaveText(v);
      }
      // not worn, then worn again: the preview empties and then shows the next reading
      await page.getByTestId("fault-not_worn").click();
      await expect(page.getByTestId("real-hr")).toHaveText("not worn");
      await expect(bpm).toHaveText("—");
      await page.getByTestId("fault-not_worn").click();
      await page.getByTestId("slider-heart_rate").fill("59");
      await expect(page.getByTestId("real-hr")).toHaveText("59 bpm");
      await expect(bpm).toHaveText("59");
    });
  }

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
    // the stop request goes first (the mocked unit is the page's twin, which the switch replaces)
    await expect.poll(() => page.evaluate(() => (window as unknown as { __bt: { connected(): boolean } }).__bt.connected())).toBe(false);
    await expect(page.getByTestId("real-band")).toContainText("ring-qc-01");
    await page.getByTestId("real-close").click();
    await expect(page.getByTestId("real-root")).toBeHidden();
    await expect(page.getByTestId("real-toggle")).toBeFocused();
  });

  for (const [lang, toggle, band, ring, connectRing, mouseBand, mouseRing, switched] of [
    [
      "pt",
      "dispositivo real",
      "pulseira real",
      "anel real",
      "conectar um anel real",
      "nenhuma pulseira encontrada. se um mac usou esta pulseira antes, ele pode estar segurando-a como um mouse: desligue e ligue o bluetooth nesse mac, ou escolha a pulseira na lista de bluetooth do sistema, e tente de novo.",
      "nenhum anel encontrado. se um mac usou este anel antes, ele pode ainda estar com ele: desligue e ligue o bluetooth nesse mac, ou escolha o anel na lista de bluetooth do sistema, e tente de novo.",
      "isto é um anel: troquei para ring-qc-01",
    ],
    [
      "es",
      "dispositivo real",
      "pulsera real",
      "anillo real",
      "conectar un anillo real",
      "no se encontró ninguna pulsera. si un mac usó esta pulsera antes, puede tenerla como un ratón: apaga y enciende el bluetooth en ese mac, o elige la pulsera en la lista de bluetooth del sistema, y vuelve a intentarlo.",
      "no se encontró ningún anillo. si un mac usó este anillo antes, puede seguir teniéndolo: apaga y enciende el bluetooth en ese mac, o elige el anillo en la lista de bluetooth del sistema, y vuelve a intentarlo.",
      "esto es un anillo: cambié a ring-qc-01",
    ],
    [
      "fr",
      "appareil réel",
      "bracelet réel",
      "bague réelle",
      "connecter une bague réelle",
      "aucun bracelet trouvé. si un mac a utilisé ce bracelet avant, il le garde peut-être comme une souris : éteins et rallume le bluetooth sur ce mac, ou choisis le bracelet dans la liste bluetooth du système, puis réessaie.",
      "aucune bague trouvée. si un mac a utilisé cette bague avant, il la garde peut-être encore : éteins et rallume le bluetooth sur ce mac, ou choisis la bague dans la liste bluetooth du système, puis réessaie.",
      "c'est une bague : passage à ring-qc-01",
    ],
  ] as const) {
    test(`speaks ${lang}: labels follow the device, the fix and the switch line`, async ({ page }) => {
      await ready(page, { advertise: "ring", name: "XX_B65A" }, `/playground/?view=2d&lang=${lang}`);
      await expect(page.getByTestId("real-toggle")).toContainText(toggle);
      await page.getByTestId("real-toggle").click();
      await expect(page.getByTestId("real-band").locator("h2")).toHaveText(band);
      await expect(page.getByTestId("real-connect")).not.toHaveText("connect a real band");
      // a band is picked and only a ring is in range: the chooser finds nothing, and the fix is in words
      await page.getByTestId("real-connect").click();
      await expect(page.getByTestId("real-mouse-hint")).toHaveText(mouseBand);
      await page.getByTestId("device-select").selectOption("ring-qc-01");
      await expect(page.getByTestId("real-band").locator("h2")).toHaveText(ring);
      await expect(page.getByTestId("real-connect")).toHaveText(connectRing);
      // and with a band picked and "every device" ticked, the ring is found and the page switches
      await page.getByTestId("device-select").selectOption("band-qc-01");
      await page.getByTestId("real-all-devices").check();
      await page.getByTestId("real-connect").click();
      await expect(page.getByTestId("real-switched")).toHaveText(switched);
      // a ring is picked and only a band is in range: the ring's wording of the fix
      const other = await page.context().newPage();
      await other.addInitScript(installMock, { advertise: "band", name: "XX_AD96" } as MockOptions);
      await other.goto(`/playground/?view=2d&lang=${lang}&device=ring-qc-01`);
      await expect.poll(() => other.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
      await other.getByTestId("real-toggle").click();
      await other.getByTestId("real-connect").click();
      await expect(other.getByTestId("real-mouse-hint")).toHaveText(mouseRing);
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
