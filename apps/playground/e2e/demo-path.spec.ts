// The browser steps of docs/demo/script.md, walked on the in-browser twin (no Python, no hardware).
// One test per script segment, in script order. The Python twin (`moq1 demo`) is covered by
// tools/demo_rehearsal.py; this file covers what that tool cannot: the clicks.
//
// Segment 3 ("ask your agent") is a person with an agent; its pre-built fallback (the gym-chain
// app with a workout) is walked here. Segment 4's agent calls are the page's own fault buttons
// (the same twin faults the MCP tool injects). Needs both builds, as playground.spec.ts does.

import { expect, test, type Page } from "@playwright/test";
import { createDeviceCodec } from "../../../sdk/ts/src/index";

const app = (page: Page) => page.frameLocator('[data-testid="app-frame"]');

async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/playground/${query}`);
  await expect(page.getByTestId("view")).toHaveAttribute("data-view", /^(2d|3d)$/);
  await expect.poll(() => page.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
  await expect(app(page).getByTestId("link-status")).toHaveAttribute("data-state", "connected");
}

test.describe("the demo script on the twin", () => {
  test("1. front door: the hero line, the session, the agent prompt, [ENTER] opens the Manual; the playground and reserve pages stay at their URLs", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1.crew")).toHaveText("MOQ1.dev, from a small crew of curious people in shenzhen");
    await expect(page.locator("#session")).toContainText("ok: the full protocol");
    await expect(page.locator("#ask")).toContainText("https://github.com/MOQ1-dev/manual");
    await expect(page.locator("#m-enter")).toContainText("[ENTER] build yourself");
    await expect(page.locator("#m-enter")).toHaveAttribute("href", /^https:\/\/github\.com\/MOQ1-dev\/manual/);
    await expect(page.locator(".menu > *")).toHaveCount(2);
    await page.goto("/reserve/");
    await expect(page.locator("body")).toContainText(/reservations open soon/i);
    await expect(page.locator("#m-enter")).toHaveAttribute("href", "https://github.com/MOQ1-dev");
    await page.goto("/playground/");
    await expect(page.getByTestId("view")).toHaveAttribute("data-view", /^(2d|3d)$/);
  });

  test("2. the twin and its panel: heart rate, steps, battery, packet log; the values move on their own", async ({ page }) => {
    await open(page, "?view=2d");
    await expect(page.getByTestId("sim-banner")).toContainText("simulated");
    for (const id of ["heart_rate", "steps", "battery"]) {
      await expect(page.getByTestId(`val-${id}`)).not.toHaveText(/^-?$/);
    }
    // a recording plays from the start: the clock in the status runs, and says the data is synthetic
    await expect(page.getByTestId("rec-status")).toContainText(/playing: resting \d+:\d\d\/\d+:\d\d\. synthetic data\./i);
    const before = await page.getByTestId("rec-status").textContent();
    await expect.poll(() => page.getByTestId("rec-status").textContent()).not.toBe(before);
    // the packet log has rows, with the app's requests decoded
    await expect(page.getByTestId("log-row").first()).toBeVisible();
  });

  test("3. the pre-built app: the gym-chain brand, live heart rate, a workout starts and stops", async ({ page }) => {
    await page.goto("/app/?brand=gym-chain");
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await expect(page.getByTestId("device-id")).toContainText("band-qc-01");
    await expect(page).toHaveTitle(/peak pulse gyms/);
    await expect(page.getByTestId("tab-live")).toBeVisible();
    await expect(page.getByTestId("live-hr")).toHaveText(/^\d+$/);
    await page.getByTestId("tab-workouts").click();
    await page.getByTestId("workout-start").click();
    await expect(page.getByTestId("workout-stop")).toBeVisible();
    await expect(page.getByTestId("workout-hr")).toHaveText(/^\d+$/);
    await page.getByTestId("workout-stop").click();
    await expect(page.getByTestId("workout-summary")).toBeVisible();
  });

  test("4. slider, then faults: the app follows, shows low battery, drops the link and reconnects, the log shows it", async ({ page }) => {
    await open(page, "?view=2d");
    // the workout runs in the app while the page's controls change the twin
    await app(page).getByTestId("tab-workouts").click();
    await app(page).getByTestId("workout-start").click();
    await page.getByTestId("slider-heart_rate").fill("150");
    await expect(app(page).getByTestId("workout-hr")).toHaveText("150");
    await page.getByTestId("fault-low_battery").click();
    await expect(app(page).getByTestId("banner-low-battery")).toBeVisible();
    await expect(app(page).getByTestId("workout-stop")).toBeVisible(); // the workout survives it
    await page.getByTestId("fault-low_battery").click();
    await page.getByTestId("fault-disconnect").click();
    await expect(app(page).getByTestId("link-log")).toContainText("reconnecting");
    await expect(app(page).getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    // "read the packet log": newest first, with what the app sent
    await expect(page.getByTestId("log-row").filter({ hasText: "realtime" }).first()).toBeVisible();
    await app(page).getByTestId("workout-stop").click();
    await expect(app(page).getByTestId("workout-summary")).toBeVisible();
  });

  test("4b. the language key [L] drives the page and the embedded app together", async ({ page }) => {
    await open(page, "?view=2d");
    await expect(app(page).getByTestId("lang-switch")).toHaveCount(0);
    await page.keyboard.press("l");
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(app(page).locator("html")).toHaveAttribute("lang", "pt-BR");
    await page.keyboard.press("l");
    await page.keyboard.press("l");
    await page.keyboard.press("l");
    await expect(app(page).locator("html")).toHaveAttribute("lang", "en");
  });

  test("5. the ring: same page, a ring-only question (device_support) answered by the twin, with the ring's own app", async ({ page }) => {
    await open(page, "?view=2d");
    await page.getByTestId("device-select").selectOption("ring-qc-01");
    await expect(app(page).getByTestId("device-id")).toContainText("ring-qc-01");
    await expect(app(page).getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await page.getByTestId("log-clear").click();
    // the bytes come from the SDK codec (the spec), as in playground.spec.ts
    const request = Array.from(createDeviceCodec("ring-qc-01").encode("device_support"));
    await page.evaluate((bytes) => {
      const host = window.moq1Playground!.host;
      host.write(host.uartWriteUuid(), bytes);
    }, request);
    await expect(page.getByTestId("log-row").filter({ hasText: "device_support" }).first()).toBeVisible();
    const dirs = await page
      .getByTestId("log-row")
      .filter({ hasText: "device_support" })
      .evaluateAll((els) => els.map((e) => e.querySelector("td.dir")?.textContent ?? ""));
    expect(dirs).toContain("in"); // the request reached the twin
    expect(dirs).toContain("out"); // and the twin answered
  });

  test("6. ordering: the reserve page says reservations open soon and takes nothing", async ({ page }) => {
    await page.goto("/reserve/");
    await expect(page.locator("body")).toContainText(/reservations open soon/i);
    await expect(page.locator("form")).toHaveCount(0);
  });
});
