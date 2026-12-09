// Branding and integrations against the real twin: an example brand rebrands the app and limits its
// features, a finished workout reaches the brand's webhook, and a failing webhook ends up in the
// outbox and is delivered on "retry now". The webhook server is played by `page.route` (the
// example brand points at the local receiver's address, which is not running here).

import { readFileSync } from "node:fs";
import { expect, test, type Page, type Route } from "@playwright/test";
import { seedConsent } from "./privacy-helpers";
import { resetTwin, setField } from "./twin";

const HOOK = "http://127.0.0.1:8787/gym";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

test.beforeEach(async () => {
  await resetTwin();
});

test.afterEach(async () => {
  await resetTwin();
});

/** Play the webhook server: answer the CORS preflight, record bodies, answer with `status()`. */
async function fakeHook(page: Page, status: () => number): Promise<{ bodies: Record<string, unknown>[] }> {
  const bodies: Record<string, unknown>[] = [];
  await page.route(`${HOOK}*`, async (route: Route) => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    bodies.push(request.postDataJSON() as Record<string, unknown>);
    return route.fulfill({ status: status(), headers: CORS, body: "" });
  });
  return { bodies };
}

async function finishWorkout(page: Page): Promise<void> {
  await page.getByTestId("tab-workouts").click();
  await page.getByTestId("workout-start").click();
  await expect(page.getByTestId("workout-stop")).toBeVisible();
  await setField("heart_rate", 130);
  await expect(page.getByTestId("workout-hr")).toHaveText("130");
  await page.getByTestId("workout-stop").click();
  await expect(page.getByTestId("workout-summary")).toBeVisible();
}

test("?brand=gym-chain shows the gym's name, logo and only its features", async ({ page }) => {
  await page.goto("/?brand=gym-chain");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.locator(".brand strong")).toHaveText("peak pulse gyms");
  await expect(page).toHaveTitle("peak pulse gyms");
  await expect(page.locator(".brand img")).toHaveAttribute("src", "brands/gym-chain/logo.svg");
  expect(await page.locator(".brand img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);

  // live, workouts, history, integrations: no sleep
  await expect(page.getByTestId("tab-live")).toBeVisible();
  await expect(page.getByTestId("tab-workouts")).toBeVisible();
  await expect(page.getByTestId("tab-history")).toBeVisible();
  await expect(page.getByTestId("tab-integrations")).toBeVisible();
  await expect(page.getByTestId("tab-sleep")).toHaveCount(0);
  await expect(page.getByTestId("tabs").getByRole("button")).toHaveCount(4);
  await expect(page.getByTestId("banners")).not.toContainText("shipped example");
});

test("the sleep example offers sleep, history and integrations only", async ({ page }) => {
  await page.goto("/?brand=sleep-programme");
  await expect(page.locator(".brand strong")).toHaveText("evenfall sleep programme");
  await expect(page.getByTestId("tabs").getByRole("button")).toHaveCount(3);
  await expect(page.getByTestId("tab-sleep")).toBeVisible();
  await expect(page.getByTestId("tab-live")).toHaveCount(0);
  await expect(page.getByTestId("tab-workouts")).toHaveCount(0);
});

test("an unknown or malformed ?brand= is ignored with a banner and the default brand stays", async ({ page }) => {
  await page.goto("/?brand=not-an-example");
  await expect(page.locator(".brand strong")).toHaveText("wellness demo");
  await expect(page.getByTestId("banners")).toContainText('"not-an-example" is not one of the shipped example brands');

  await page.goto("/?brand=..%2F..%2Fetc");
  await expect(page.locator(".brand strong")).toHaveText("wellness demo");
  await expect(page.getByTestId("banners")).toContainText("not a brand id");
});

test("a finished workout is POSTed to the brand's webhook as workout.finished", async ({ page }) => {
  const hook = await fakeHook(page, () => 204);
  await seedConsent(page, { share: true }); // sharing is off until the user turns it on
  await page.goto("/?brand=gym-chain");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await finishWorkout(page);

  await expect.poll(() => hook.bodies.length).toBe(1);
  const body = hook.bodies[0] as Record<string, any>;
  expect(body.schema).toBe("moq1.session.v1");
  expect(body.event).toBe("workout.finished");
  expect(body.id).toMatch(/^workout\.finished:\d+$/);
  expect(body.device).toEqual({ id: "band-qc-01", platform: expect.any(String) });
  expect(body.workout.maxHrSeen).toBe(130);
  expect(body.workout.maxHrSetting).toBe(185); // the gym brand's own maximum
  expect(body.workout.zoneSec).toHaveLength(6);
  expect(Object.keys(body).sort()).toEqual(["device", "event", "id", "schema", "sentAt", "workout"]);

  await page.getByTestId("tab-integrations").click();
  await expect(page.getByTestId("webhook-host")).toHaveText("127.0.0.1:8787");
  await expect(page.getByTestId("webhook-last")).toContainText("delivered");
  await expect(page.getByTestId("webhook-outbox")).toHaveAttribute("data-count", "0");
});

test("a failing webhook lands in the outbox and is delivered on retry", async ({ page }) => {
  let status = 500;
  const hook = await fakeHook(page, () => status);
  await seedConsent(page, { share: true });
  await page.goto("/?brand=gym-chain");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await finishWorkout(page);

  await expect.poll(() => hook.bodies.length).toBe(1);
  await page.getByTestId("tab-integrations").click();
  await expect(page.getByTestId("webhook-outbox")).toHaveAttribute("data-count", "1");
  await expect(page.getByTestId("webhook-last")).toContainText("failed");
  await expect(page.getByTestId("webhook-last")).toContainText("HTTP 500");

  // the server recovers; the same payload (same id) is delivered
  status = 204;
  await page.getByTestId("webhook-retry").click();
  await expect(page.getByTestId("webhook-outbox")).toHaveAttribute("data-count", "0");
  await expect(page.getByTestId("webhook-last")).toContainText("delivered");
  expect(hook.bodies).toHaveLength(2);
  expect(hook.bodies[1]).toEqual(hook.bodies[0]); // the retry is byte for byte the first payload
  await expect(page.getByTestId("webhook-retry")).toBeDisabled();
});

test("a queued delivery survives a reload and waits for its backoff", async ({ page }) => {
  let status = 500;
  const hook = await fakeHook(page, () => status);
  await seedConsent(page, { share: true });
  await page.goto("/?brand=gym-chain");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await finishWorkout(page);
  await expect.poll(() => hook.bodies.length).toBe(1);

  // the backoff has not passed, so reloading does not resend; "retry now" is the manual path
  status = 204;
  await page.reload();
  // the app flushes at start-up: wait until the link is up and the network has gone quiet, so a
  // (wrong) resend would already have reached the fake server before we look
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.waitForLoadState("networkidle");
  await page.getByTestId("tab-integrations").click();
  await expect(page.getByTestId("webhook-outbox")).toHaveAttribute("data-count", "1");
  await expect(page.getByTestId("webhook-last")).toContainText("HTTP 500"); // still the old failure, nothing newer
  await expect.poll(() => hook.bodies.length, { timeout: 1_000 }).toBe(1);
  expect(hook.bodies).toHaveLength(1);
});

test("export downloads history as CSV and JSON", async ({ page }) => {
  await fakeHook(page, () => 204);
  await seedConsent(page, { share: true });
  await page.goto("/?brand=gym-chain");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await finishWorkout(page);
  await page.getByTestId("tab-integrations").click();

  const csv = page.waitForEvent("download");
  await page.getByTestId("export-workouts-csv").click();
  const csvDownload = await csv;
  expect(csvDownload.suggestedFilename()).toMatch(/^workouts-\d{4}-\d{2}-\d{2}\.csv$/);

  const json = page.waitForEvent("download");
  await page.getByTestId("export-json").click();
  const jsonDownload = await json;
  expect(jsonDownload.suggestedFilename()).toMatch(/^history-.*\.json$/);
  const doc = JSON.parse(readFileSync((await jsonDownload.path()) as string, "utf8"));
  expect(doc.schema).toBe("moq1.history.v1");
  expect(doc.workouts).toHaveLength(1);
  expect(doc.sleep).toEqual([]);
});
