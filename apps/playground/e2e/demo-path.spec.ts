// The browser steps of docs/demo/script.md, walked on the in-browser twin (no Python, no hardware).
// One test per script segment, in script order. The Python twin (`moq1 demo`) is covered by
// tools/demo_rehearsal.py; this file covers what that tool cannot: the clicks.
//
// Segment 3 ("ask your agent") is a person with an agent; its pre-built fallback (the gym-chain
// app with a workout) is walked here, standalone at /app/. Segment 4's agent calls are the page's own
// fault buttons (the same twin faults the MCP tool injects), and the app is the studio's preview, which
// talks to the twin over the spec's bytes. Needs both builds, as playground.spec.ts does.

import { expect, test, type Page } from "@playwright/test";
import { createDeviceCodec } from "../../../sdk/ts/src/index";

/** A module of the studio's preview. */
const preview = (page: Page, id: string) => page.locator(`[data-testid="st-modules"] > [data-module="${id}"]`);
const bpm = (page: Page) => preview(page, "hr").locator(".moq-w-big");

/** The page is ready when the twin exists and the device view has drawn (the preview is not waited for). */
async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/playground/${query}`);
  await expect(page.getByTestId("view")).toHaveAttribute("data-view", /^(2d|3d)$/);
  await expect.poll(() => page.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
}

/** The preview's own requests, as the page's twin logged them: `in` rows of a command. */
const requestsOf = (page: Page, command: string) =>
  page.evaluate((name) => {
    const rows = window.moq1Playground!.host.twin.log.toDicts() as unknown as { direction: string; command: string | null }[];
    return rows.filter((r) => r.direction === "in" && r.command === name).length;
  }, command);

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
    // the packet log has rows: the preview's requests (the `in` rows) and the twin's answers, decoded
    await expect(page.getByTestId("log-row").first()).toBeVisible();
    await expect(page.getByTestId("log-app-note")).toBeVisible();
    await expect.poll(() => requestsOf(page, "set_time")).toBeGreaterThan(0);
    await expect.poll(() => requestsOf(page, "realtime_start")).toBeGreaterThan(0);
    await expect(page.getByTestId("log-row").filter({ hasText: "set_time" }).first()).toBeVisible();
    const live = page.getByTestId("log-row").filter({ hasText: "realtime_start" });
    await expect(live.first()).toBeVisible();
    const dirs = await live.evaluateAll((els) => els.map((e) => e.querySelector("td.dir")?.textContent ?? ""));
    expect(dirs).toContain("in"); // the preview's request
    expect(dirs).toContain("out"); // the twin's answer
    // and the preview shows the heart rate that came back over those bytes
    await expect(bpm(page)).toHaveText(/^\d+$/);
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

  test("4. slider, then faults: the preview follows, shows low battery, drops the link and reconnects, the log shows it", async ({ page }) => {
    // the gym template has workouts and zones; the alerts widget is added to read the faults
    await open(page, "?view=2d&lang=en#studio&t=gym&m=hr.workouts.zones.alerts");
    await expect(bpm(page)).toHaveText(/^\d+$/); // the preview's link is up: its bytes brought a reading
    // the workout runs in the preview while the page's controls change the twin
    await preview(page, "workouts").locator('button[data-key="start"]').click();
    await expect(preview(page, "workouts").locator('button[data-key="stop"]')).toBeVisible();
    await page.getByTestId("slider-heart_rate").fill("150");
    await expect(bpm(page)).toHaveText("150");
    await page.getByTestId("fault-low_battery").click();
    await expect(preview(page, "alerts")).toContainText("band battery is low");
    await expect(preview(page, "workouts").locator('button[data-key="stop"]')).toBeVisible(); // the workout survives it
    await page.getByTestId("fault-low_battery").click();
    await expect(preview(page, "alerts")).not.toContainText("band battery is low");
    // the drop: the "not connected" alert can be as short as the twin's 1 s, so an observer notes it
    await page.evaluate(() => {
      const w = window as unknown as { __sawDown: boolean };
      w.__sawDown = false;
      const el = document.querySelector('[data-testid="st-modules"]') as HTMLElement;
      new MutationObserver(() => {
        if (el.textContent?.includes("the band is not connected")) w.__sawDown = true;
      }).observe(el, { subtree: true, childList: true, characterData: true });
    });
    const before = await requestsOf(page, "set_time");
    await page.getByTestId("fault-disconnect").click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __sawDown: boolean }).__sawDown)).toBe(true);
    // back: the preview asks again (set_time goes out once more) and the heart rate shows again
    await expect.poll(() => requestsOf(page, "set_time"), { timeout: 15_000 }).toBeGreaterThan(before);
    await expect(bpm(page)).toHaveText("150", { timeout: 15_000 });
    await expect(preview(page, "alerts")).not.toContainText("the band is not connected");
    // "read the packet log": newest first, with what the preview sent
    await expect(page.getByTestId("log-row").filter({ hasText: "realtime" }).first()).toBeVisible();
    await expect(preview(page, "workouts").locator('button[data-key="stop"]')).toBeVisible(); // still running
    await preview(page, "workouts").locator('button[data-key="stop"]').click();
    await expect(preview(page, "workouts").locator('button[data-key="start"]')).toBeVisible();
  });

  test("4b. the language key [L] drives the page and the preview together", async ({ page }) => {
    await open(page, "?view=2d&lang=en#studio&m=hr.steps.alerts");
    const title = preview(page, "hr").locator(".moq-w-title");
    await expect(title).toHaveText("heart rate");
    await page.keyboard.press("l");
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "pt-BR");
    await expect(title).toHaveText("frequência cardíaca");
    await page.keyboard.press("l");
    await page.keyboard.press("l");
    await page.keyboard.press("l");
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "en");
    await expect(title).toHaveText("heart rate");
  });

  test("5. the ring: same page, the preview's link comes up on the ring, a ring-only question (device_support) answered by the twin", async ({ page }) => {
    await open(page, "?view=2d&lang=en");
    await expect(bpm(page)).toHaveText(/^\d+$/);
    await page.getByTestId("device-select").selectOption("ring-qc-01");
    await expect.poll(() => page.evaluate(() => window.moq1Playground?.deviceId)).toBe("ring-qc-01");
    // the preview starts again on the ring's twin: its set_time goes out as bytes on the new log
    await expect.poll(() => requestsOf(page, "set_time")).toBeGreaterThan(0);
    await expect(bpm(page)).toHaveText(/^\d+$/);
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
