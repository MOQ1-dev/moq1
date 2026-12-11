// Switching from the twin to a real device, with no radio: a mocked navigator.bluetooth whose one
// "nearby device" is a twin in the page (see real-device-mock.ts). The app's whole Web Bluetooth
// path runs: the control, the permission notice, the browser chooser (mocked), GATT, notifications,
// the SDK codec, the values, the fallback to the twin and the phone-width layout.

import { expect, test, type Page } from "@playwright/test";
import { installMock, type MockOptions } from "./real-device-mock";

async function open(page: Page, mock: MockOptions = {}, url = "/?lang=en"): Promise<void> {
  await page.addInitScript(installMock, mock);
  await page.goto(url);
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
}

const requests = (page: Page) => page.evaluate(() => (window as unknown as { __bt: { requests: unknown[] } }).__bt.requests.length);
const bandConnected = (page: Page) => page.evaluate(() => (window as unknown as { __bt: { connected(): boolean } }).__bt.connected());

/** The device picker the app shows when the spec cannot tell the band from the ring by name. */
async function pickBand(page: Page): Promise<void> {
  await expect(page.getByTestId("device-picker")).toBeVisible();
  await page.getByTestId("device-picker").locator("xpath=following-sibling::button").click();
}

async function connectReal(page: Page): Promise<void> {
  await page.getByTestId("mode-ble").click();
  await page.getByTestId("real-continue").click();
  await pickBand(page);
  await expect(page.getByTestId("mode-sim")).toHaveText("back to the twin");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
}

test.describe("connect a real device", () => {
  test("the control is offered, and nothing is asked of the browser before the notice is answered", async ({ page }) => {
    await open(page);
    await expect(page.getByTestId("mode-ble")).toBeVisible();
    await expect(page.getByTestId("mode-ble")).toHaveText("connect real device");
    await expect(page.getByTestId("mode-sim")).toHaveAttribute("aria-current", "true");
    await expect(page.getByTestId("real-unsupported")).toHaveCount(0);
    await expect(page.getByTestId("real-notice")).toHaveCount(0);

    await page.getByTestId("mode-ble").click();
    const notice = page.getByTestId("real-notice");
    await expect(notice).toBeVisible();
    await expect(notice).toBeFocused();
    await expect(page.getByTestId("real-notice-reads")).toContainText("battery level, firmware version and hardware version");
    await expect(page.getByTestId("real-notice-reads")).toContainText("live heart rate");
    await expect(notice).toContainText("sets the device's clock");
    await expect(page.getByTestId("real-notice-stays")).toContainText("nothing leaves this browser tab");
    await expect(notice).toContainText("back to the twin");
    await expect(notice).toContainText("site settings");
    await expect(notice).toContainText("wellness readings only");
    await expect(page.getByTestId("real-notice-unverified")).toContainText("only a few commands are verified on hardware so far");
    // the chooser has not been opened, and the twin is still the source
    expect(await requests(page)).toBe(0);
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await expect(page.getByTestId("device-id")).toContainText("band-qc-01");
  });

  test("cancel, and Escape, close the notice and stay on the twin", async ({ page }) => {
    await open(page);
    await page.getByTestId("mode-ble").click();
    await page.getByTestId("real-cancel").click();
    await expect(page.getByTestId("real-notice")).toHaveCount(0);
    await expect(page.getByTestId("mode-ble")).toBeFocused();
    await page.keyboard.press("Enter"); // the keyboard reaches the button and the notice
    await expect(page.getByTestId("real-notice")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("real-notice")).toHaveCount(0);
    await expect(page.getByTestId("mode-sim")).toHaveAttribute("aria-current", "true");
    expect(await requests(page)).toBe(0);
  });

  test("continue opens the chooser, connects, shows the live heart rate from the twin behind the mock, and back to the twin is one tap", async ({ page }) => {
    await open(page);
    await page.getByTestId("mode-ble").click();
    await page.getByTestId("real-continue").click();
    // the chooser was called from the click, with the scan filter the SDK gives
    await expect.poll(() => requests(page)).toBe(1);
    type Filter = { services?: string[]; manufacturerData?: { companyIdentifier: number; dataPrefix: ArrayLike<number> }[] };
    const asked = await page.evaluate(
      () => (window as unknown as { __bt: { requests: { filters: Filter[]; optionalServices: string[] }[] } }).__bt.requests[0],
    );
    const filters = asked?.filters ?? [];
    // the manufacturer-data filter, both 16-bit category services and the platform service (twin)
    const mfr = filters.find((f) => f.manufacturerData);
    expect(mfr?.manufacturerData?.[0]?.companyIdentifier).toBe(0x1234);
    expect(Array.from(mfr?.manufacturerData?.[0]?.dataPrefix ?? [])).toEqual([0xfe, 0xe7]);
    const services = filters.flatMap((f) => f.services ?? []).map((s) => s.toLowerCase());
    expect(services).toContain("0000fe00-0000-1000-8000-00805f9b34fb");
    expect(services).toContain("0000fee7-0000-1000-8000-00805f9b34fb");
    expect(services.some((s) => s.startsWith("6e40fff0"))).toBe(true);
    // what a connected unit exposes is declared up front
    for (const prefix of ["6e40fff0", "de5bf728", "0000180a"]) {
      expect(asked?.optionalServices.some((s) => s.toLowerCase().startsWith(prefix)), prefix).toBe(true);
    }
    await pickBand(page);

    await expect(page.getByTestId("mode-sim")).toHaveText("back to the twin");
    await expect(page.getByTestId("mode-ble")).toHaveText("real device");
    // the advertised name (the mock's `band_0001`) is never shown: the friendly name is
    await expect(page.getByTestId("real-name")).toHaveText("moq1 band · 0001");
    await expect(page.getByTestId("real-name")).toBeFocused(); // focus lands on the device name once it settles
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await expect(page.getByTestId("device-id")).toContainText("band-qc-01");
    await expect(page.getByTestId("real-notice")).toHaveCount(0);
    await expect(page.getByTestId("banner-simulated")).toHaveCount(0); // no longer the twin
    await expect(page.getByTestId("banner-real-check")).toContainText("to be checked on the real device");
    await expect(page.getByTestId("live-hr")).toHaveText(/^\d{2,3}$/);
    await expect(page.getByTestId("firmware")).toBeVisible(); // read over the mocked link
    await page.getByTestId("about").locator("summary").click();
    await expect(page.getByTestId("about")).toContainText("real device (web bluetooth)");
    await expect(page.getByTestId("confidence-note")).toContainText("verified");

    // one tap back to the twin
    await page.getByTestId("mode-sim").click();
    await expect(page.getByTestId("mode-ble")).toHaveText("connect real device");
    await expect(page.getByTestId("mode-sim")).toHaveAttribute("aria-current", "true");
    await expect(page.getByTestId("real-name")).toHaveCount(0);
    await expect(page.getByTestId("banner-real-check")).toHaveCount(0);
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await expect.poll(() => bandConnected(page)).toBe(false);
    await expect(page.getByTestId("live-hr")).toHaveText(/^\d{2,3}$/);
  });

  test("a ring advertisement preselects ring-qc-01 in the pick step, which still asks", async ({ page }) => {
    await open(page, { advertise: "ring" });
    await page.getByTestId("mode-ble").click();
    await page.getByTestId("real-continue").click();
    await expect(page.getByTestId("device-picker")).toBeVisible();
    await expect(page.getByTestId("device-picker")).toHaveValue("ring-qc-01");
  });

  test("a listed device shows its friendly name from the stand name map, not its advertised name", async ({ page }) => {
    await open(page, { advertise: "ring", name: "XX_B65A" });
    await page.getByTestId("mode-ble").click();
    await page.getByTestId("real-continue").click();
    await expect(page.getByTestId("device-picker")).toHaveValue("ring-qc-01");
    await page.getByTestId("device-picker").locator("xpath=following-sibling::button").click();
    await expect(page.getByTestId("real-name")).toHaveText("moq1 ring 1");
    await expect(page.locator("#app")).not.toContainText("XX_B65A");
  });

  test("a band advertisement keeps the band preselected, and without watchAdvertisements the pick starts from the brand device", async ({ page }) => {
    await open(page, { advertise: "band" });
    await page.getByTestId("mode-ble").click();
    await page.getByTestId("real-continue").click();
    await expect(page.getByTestId("device-picker")).toHaveValue("band-qc-01");
    await page.getByTestId("mode-sim").click();

    const second = await page.context().newPage();
    const ringNoWatch: MockOptions = { advertise: "ring", noWatch: true };
    await second.addInitScript(installMock, ringNoWatch);
    await second.goto("/?lang=en");
    await expect(second.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await second.getByTestId("mode-ble").click();
    await second.getByTestId("real-continue").click();
    await expect(second.getByTestId("device-picker")).toHaveValue("band-qc-01"); // nothing heard: as before
    await second.close();
  });

  test("a closed chooser goes back to the twin quietly, with a way to try again", async ({ page }) => {
    await open(page, { reject: "NotFoundError" });
    await page.getByTestId("mode-ble").click();
    await page.getByTestId("real-continue").click();
    const note = page.getByTestId("banner-real-cancelled");
    await expect(note).toBeVisible();
    await expect(note).toContainText("no device was chosen");
    await expect(note).toHaveClass(/info/);
    await expect(note).toBeFocused();
    await expect(page.getByTestId("banner-real-failed")).toHaveCount(0);
    await expect(page.getByTestId("mode-sim")).toHaveAttribute("aria-current", "true");
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await expect(page.getByTestId("device-id")).toContainText("band-qc-01");
    expect(await requests(page)).toBe(1);
    // try again: the notice comes back, the note goes away
    await page.getByTestId("real-try-again").click();
    await expect(page.getByTestId("real-notice")).toBeFocused();
    await expect(page.getByTestId("banner-real-cancelled")).toHaveCount(0);
  });

  test("a refused permission goes back to the twin with a warning", async ({ page }) => {
    await open(page, { reject: "SecurityError" });
    await page.getByTestId("mode-ble").click();
    await page.getByTestId("real-continue").click();
    await expect(page.getByTestId("banner-real-failed")).toContainText("went back to the twin");
    await expect(page.getByTestId("banner-real-failed")).toHaveClass(/warning/);
    await expect(page.getByTestId("banner-real-failed")).toBeFocused();
    await expect(page.getByTestId("mode-sim")).toHaveAttribute("aria-current", "true");
  });

  test("a link that drops and does not come back falls back to the twin with a banner", async ({ page }) => {
    test.slow(); // the reconnect attempts back off for about 17 s before the app gives up
    await open(page);
    await connectReal(page);
    await page.evaluate(() => (window as unknown as { __bt: { drop(): void } }).__bt.drop());
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "reconnecting");
    // the reconnect attempts give up after about 17 s
    const banner = page.getByTestId("banner-real-lost");
    await expect(banner).toBeVisible({ timeout: 40_000 });
    await expect(banner).toContainText("went back to the twin");
    await expect(page.getByTestId("mode-sim")).toHaveAttribute("aria-current", "true");
    await expect(page.getByTestId("mode-ble")).toHaveText("connect real device");
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await expect(page.getByTestId("real-try-again")).toBeVisible();
  });

  test("without web bluetooth the control is hidden and one line says why", async ({ page }) => {
    await page.addInitScript(installMock, { absent: true });
    await page.goto("/?lang=en");
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await expect(page.getByTestId("mode-ble")).toHaveCount(0);
    // the bar still says the app is on the twin
    await expect(page.getByTestId("mode-sim")).toHaveText("simulated");
    const reason = page.getByTestId("real-unsupported");
    await expect(reason).toHaveText("real devices need chrome or edge with bluetooth; this browser has no web bluetooth.");
    await expect(reason).toHaveAttribute("data-reason", "no-bluetooth");
    await expect(page.getByTestId("real-notice")).toHaveCount(0);
  });

  test("on a page that is not a secure context the reason is https or localhost", async ({ page }) => {
    await page.addInitScript(installMock, { insecure: true });
    await page.goto("/?lang=en");
    await expect(page.getByTestId("mode-ble")).toHaveCount(0);
    const reason = page.getByTestId("real-unsupported");
    await expect(reason).toHaveText("real devices need https or localhost; this page is not a secure context.");
    await expect(reason).toHaveAttribute("data-reason", "insecure");
  });

  test("the embedded app keeps hiding the control and the reason", async ({ page }) => {
    await page.addInitScript(installMock, {});
    await page.goto("/?embed=1");
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await expect(page.getByTestId("mode-ble")).toHaveCount(0);
    await expect(page.getByTestId("mode-sim")).toHaveCount(0);
    await expect(page.getByTestId("real-unsupported")).toHaveCount(0);
  });

  for (const [code, connect, title, back] of [
    ["pt", "conectar dispositivo real", "conectar um dispositivo real", "voltar ao gêmeo"],
    ["es", "conectar dispositivo real", "conectar un dispositivo real", "volver al gemelo"],
    ["fr", "connecter un appareil réel", "connecter un appareil réel", "retour au jumeau"],
  ] as const) {
    test(`speaks ${code}`, async ({ page }) => {
      await open(page, {}, `/?lang=${code}`);
      await expect(page.getByTestId("mode-ble")).toHaveText(connect);
      await page.getByTestId("mode-ble").click();
      await expect(page.getByTestId("real-notice").locator("h2")).toHaveText(title);
      await expect(page.getByTestId("real-continue")).not.toHaveText("continue to the chooser");
      await page.getByTestId("real-continue").click();
      await pickBand(page);
      await expect(page.getByTestId("mode-sim")).toHaveText(back);
    });
  }

  test("the language switch redraws an open notice and keeps it open", async ({ page }) => {
    await open(page);
    await page.getByTestId("mode-ble").click();
    await page.getByTestId("lang-switch").click();
    await expect(page.getByTestId("real-notice").locator("h2")).toHaveText("conectar um dispositivo real");
    expect(await requests(page)).toBe(0);
  });
});

// --- phone widths: no sideways scroll, touch targets of at least 44 px, the notice fits

for (const [width, height] of [
  [390, 844],
  [360, 780],
] as const) {
  test.describe(`at ${width} x ${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: true });

    const noSidewaysScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

    const tall = async (page: Page, testId: string) => {
      // the shell redraws its banners as the link settles: ask again until the node is the settled one
      const size = () => page.getByTestId(testId).evaluate((el) => ({ w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height }));
      await expect.poll(async () => (await size()).h, { message: `${testId} height` }).toBeGreaterThanOrEqual(44);
      await expect.poll(async () => (await size()).w, { message: `${testId} width` }).toBeGreaterThanOrEqual(44);
    };

    test("the bar and the notice fit, and every control is a touch target", async ({ page }) => {
      await open(page);
      expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
      await tall(page, "mode-ble");
      await tall(page, "mode-sim");
      await tall(page, "lang-switch");

      await page.getByTestId("mode-ble").tap();
      const notice = page.getByTestId("real-notice");
      await expect(notice).toBeVisible();
      expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
      const box = await notice.boundingBox();
      expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(width);
      await tall(page, "real-continue");
      await tall(page, "real-cancel");
      await page.getByTestId("real-continue").scrollIntoViewIfNeeded();
      await expect(page.getByTestId("real-continue")).toBeInViewport();
    });

    test("on a real device the bar still fits, with the friendly name and the way back", async ({ page }) => {
      await open(page, { name: "XX_0F1E" });
      await page.getByTestId("mode-ble").tap();
      await page.getByTestId("real-continue").tap();
      await pickBand(page);
      await expect(page.getByTestId("real-name")).toHaveText("moq1 band · 0F1E");
      expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
      await tall(page, "mode-sim");
      await expect(page.getByTestId("banner-real-check")).toBeVisible();
    });

    test("the fallback banner and its button fit and can be touched", async ({ page }) => {
      await open(page, { reject: "NotFoundError" });
      await page.getByTestId("mode-ble").tap();
      await page.getByTestId("real-continue").tap();
      await expect(page.getByTestId("banner-real-cancelled")).toBeVisible();
      expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
      await tall(page, "real-try-again");
    });

    test("without web bluetooth the reason line fits", async ({ page }) => {
      await page.addInitScript(installMock, { absent: true });
      await page.goto("/");
      await expect(page.getByTestId("real-unsupported")).toBeVisible();
      expect(await noSidewaysScroll(page)).toBeLessThanOrEqual(0);
    });
  });
}
