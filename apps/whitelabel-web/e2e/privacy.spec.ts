// Privacy by default, against the real twin: the first-run card and the consent it records, the
// region notice, export of the user's own data, delete of everything, the privacy texts in four
// languages, and the webhook that sends nothing until the user turns sharing on.

import { readFileSync } from "node:fs";
import { expect, test, type Page, type Route } from "@playwright/test";
import { APP_KEYS, NOTICE_VERSION, seedConsent } from "./privacy-helpers";
import { resetTwin, setField } from "./twin";

test.beforeEach(async () => {
  await resetTwin();
});

test.afterEach(async () => {
  await resetTwin();
});

const HOOK = "http://127.0.0.1:8787/gym";
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
};

/** Play the brand's webhook server (see brand.spec.ts). */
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

async function connected(page: Page): Promise<void> {
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
}

/** Start, run and stop a workout; the first one of a page starts from the Workouts tab. */
async function finishWorkout(page: Page, bpm = 130): Promise<void> {
  await page.getByTestId("tab-workouts").click();
  const again = page.getByTestId("workout-new");
  if (await again.isVisible()) await again.click();
  await page.getByTestId("workout-start").click();
  await expect(page.getByTestId("workout-stop")).toBeVisible();
  await setField("heart_rate", bpm);
  await expect(page.getByTestId("workout-hr")).toHaveText(String(bpm));
  await page.getByTestId("workout-stop").click();
  await expect(page.getByTestId("workout-summary")).toBeVisible();
}

/** Open the Sleep tab: the nights are read and saved on the way. */
async function syncSleep(page: Page): Promise<void> {
  await page.getByTestId("tab-sleep").click();
  await expect(page.getByTestId("sleep-night").first()).toBeVisible();
}

async function openPanel(page: Page) {
  const panel = page.getByTestId("privacy");
  if (!(await panel.evaluate((el: HTMLDetailsElement) => el.open))) await panel.locator("summary").click();
  return panel;
}

const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key);

test("first run: the card shows, sharing is unchecked, continue records the consent and the card stays gone", async ({ page }) => {
  await page.goto("/?brand=gym-chain");
  await connected(page); // the band connects underneath: nothing leaves the device
  const card = page.getByTestId("privacy-first-run");
  await expect(card).toBeVisible();
  await expect(card.getByTestId("privacy-notice")).toHaveAttribute("data-region", "br"); // the brand's region
  await expect(card.getByTestId("privacy-share-webhook")).not.toBeChecked();
  await expect(card).toContainText("127.0.0.1:8787"); // names who it would send to
  expect(await stored(page, "privacy.v1")).toBeNull();

  await card.getByTestId("privacy-continue").click();
  await expect(page.getByTestId("privacy-first-run")).toHaveCount(0);
  const record = JSON.parse((await stored(page, "privacy.v1")) as string);
  expect(record.noticeVersion).toBe(NOTICE_VERSION);
  expect(new Date(record.acknowledgedAt).toISOString()).toBe(record.acknowledgedAt);
  expect(record.region).toBe("br");
  expect(record.scopes.webhook.granted).toBe(false);
  expect(record.log.map((e: { type: string }) => e.type)).toEqual(["acknowledged"]);

  await page.reload();
  await connected(page);
  await expect(page.getByTestId("privacy-first-run")).toHaveCount(0);
});

test("first run without a webhook says the app shares nothing; embedded mode shows no card", async ({ page }) => {
  await page.goto("/");
  await connected(page);
  const card = page.getByTestId("privacy-first-run");
  await expect(card).toBeVisible();
  await expect(card.getByTestId("privacy-notice")).toHaveAttribute("data-region", "unknown"); // the default brand has no region
  await expect(card.getByTestId("privacy-share-webhook")).toHaveCount(0);
  await expect(card.getByTestId("privacy-shares-nothing")).toContainText("shares nothing");

  await page.goto("/?embed=1");
  await connected(page);
  await expect(page.getByTestId("privacy-first-run")).toHaveCount(0);
  await expect(page.getByTestId("privacy")).toHaveCount(1); // the panel is still reachable
  expect(await stored(page, "privacy.v1")).toBeNull(); // and nothing was recorded
});

test("switching the region changes the notice, on the card and in the panel", async ({ page }) => {
  await page.goto("/");
  await connected(page);
  const card = page.getByTestId("privacy-first-run");
  const notice = card.getByTestId("privacy-notice");
  await expect(notice).toHaveAttribute("data-region", "unknown");
  await expect(notice).toContainText("strictest defaults");
  // the select offers every region and unknown, named in the current language
  await expect(card.getByTestId("privacy-region").locator("option")).toHaveCount(11);

  await card.getByTestId("privacy-region").selectOption("eu");
  await expect(notice).toHaveAttribute("data-region", "eu");
  await expect(notice).toContainText("GDPR");
  await expect(notice).toContainText("about 30 days");
  await expect(notice).toContainText("under 16, a parent's or guardian's consent may be needed");

  await card.getByTestId("privacy-region").selectOption("us-wa");
  await expect(notice).toHaveAttribute("data-region", "us-wa");
  await expect(notice).toContainText("my health my data act");
  await expect(notice).toContainText("about 45 days");

  await card.getByTestId("privacy-region").selectOption("cn");
  await expect(notice).toContainText("PIPL");
  await expect(notice).toContainText("also be available in");

  // the choice is what continue records, and the panel shows the same notice
  await card.getByTestId("privacy-continue").click();
  const record = JSON.parse((await stored(page, "privacy.v1")) as string);
  expect(record.region).toBe("cn");
  const panel = await openPanel(page);
  await expect(panel.getByTestId("privacy-notice")).toHaveAttribute("data-region", "cn");
  await panel.getByTestId("privacy-region").selectOption("br");
  await expect(panel.getByTestId("privacy-notice")).toHaveAttribute("data-region", "br");
  await expect(panel.getByTestId("privacy-notice")).toContainText("LGPD");
  const changed = JSON.parse((await stored(page, "privacy.v1")) as string);
  expect(changed.region).toBe("br");
  expect(changed.log.map((e: { type: string }) => e.type)).toEqual(["acknowledged", "region-changed"]);
});

test("export: one JSON file with all my data, and the workouts and sleep CSVs", async ({ page }) => {
  await seedConsent(page, { region: "eu" });
  await page.goto("/");
  await connected(page);
  await finishWorkout(page, 130);
  await syncSleep(page);

  const panel = await openPanel(page);
  await expect(panel.getByTestId("privacy-consent-status")).toContainText(NOTICE_VERSION);

  const json = page.waitForEvent("download");
  await panel.getByTestId("privacy-export-json").click();
  const jsonDownload = await json;
  expect(jsonDownload.suggestedFilename()).toMatch(/^wellness-demo-data-\d{4}-\d{2}-\d{2}\.json$/);
  const doc = JSON.parse(readFileSync((await jsonDownload.path()) as string, "utf8"));
  expect(doc.schema).toBe("moq1.user-data.v1");
  expect(doc.region).toBe("eu");
  expect(doc.consent.noticeVersion).toBe(NOTICE_VERSION);
  expect(doc.app).toMatchObject({ brand: "wellness demo", noticeVersion: NOTICE_VERSION });
  expect(doc.history.workouts).toHaveLength(1);
  expect(doc.history.workouts[0].maxHrSeen).toBe(130);
  expect(doc.history.sleep.length).toBeGreaterThanOrEqual(1);
  expect(doc.history.sleep[0].totalMinutes).toBeGreaterThan(0);
  expect(doc.webhookQueue).toEqual([]);

  const workouts = page.waitForEvent("download");
  await panel.getByTestId("privacy-export-workouts-csv").click();
  const workoutsDownload = await workouts;
  expect(workoutsDownload.suggestedFilename()).toMatch(/^workouts-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = readFileSync((await workoutsDownload.path()) as string, "utf8").split("\r\n");
  expect(csv[0]).toMatch(/^started_at,ended_at,duration_s,/);
  expect(csv[1]).toContain(",130,"); // the highest heart rate of the one workout
  expect(csv.filter((line) => line !== "")).toHaveLength(2);

  const sleep = page.waitForEvent("download");
  await panel.getByTestId("privacy-export-sleep-csv").click();
  const sleepDownload = await sleep;
  expect(sleepDownload.suggestedFilename()).toMatch(/^sleep-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(readFileSync((await sleepDownload.path()) as string, "utf8")).toMatch(/^date,start,end,total_min,/);
});

test("delete: cancel keeps everything, confirm empties the app, removes every key and brings the first-run card back", async ({ page }) => {
  await seedConsent(page);
  await page.goto("/");
  await connected(page);
  await finishWorkout(page);
  await syncSleep(page);
  await page.getByTestId("tab-history").click();
  await expect(page.getByTestId("history-workout")).toHaveCount(1);
  expect(await stored(page, "history.v1")).not.toBeNull();
  await expect(page.getByTestId("privacy-first-run")).toHaveCount(0);

  const panel = await openPanel(page);
  await panel.getByTestId("privacy-delete").click();
  await expect(panel.getByTestId("privacy-delete-confirm")).toBeVisible();
  await panel.getByTestId("privacy-delete-cancel").click();
  await expect(panel.getByTestId("privacy-delete-confirm")).toHaveCount(0);
  await expect(page.getByTestId("history-workout")).toHaveCount(1); // nothing was touched

  await panel.getByTestId("privacy-delete").click();
  await panel.getByTestId("privacy-delete-confirm").click();
  await expect(page.getByTestId("history-empty")).toBeVisible();
  await expect(page.getByTestId("history-workout")).toHaveCount(0);
  await expect(page.getByTestId("history-sleep")).toHaveCount(0);
  const keys = await page.evaluate(() => Object.keys(localStorage));
  for (const key of APP_KEYS) expect(keys, key).not.toContain(key);
  expect(keys).toEqual([]);
  await expect(page.getByTestId("privacy-first-run")).toBeVisible(); // asked again, as on a first visit

  await page.reload();
  await connected(page);
  await expect(page.getByTestId("privacy-first-run")).toBeVisible();
  await page.getByTestId("tab-history").click();
  await expect(page.getByTestId("history-empty")).toBeVisible();
});

test("the language switch changes the privacy texts in place: card and panel", async ({ page }) => {
  await page.goto("/");
  await connected(page);
  const card = page.getByTestId("privacy-first-run");
  const panel = page.getByTestId("privacy");
  await expect(card.locator("h2")).toHaveText("your data stays on this device");
  await expect(card.getByTestId("privacy-continue")).toHaveText("continue");
  await expect(panel.locator("summary")).toHaveText("privacy and your data");
  await expect(card.getByTestId("privacy-notice")).toContainText("strictest defaults");

  await page.getByTestId("lang-switch").click(); // pt
  await expect(card.locator("h2")).toHaveText("seus dados ficam neste dispositivo");
  await expect(card.getByTestId("privacy-continue")).toHaveText("continuar");
  await expect(panel.locator("summary")).toHaveText("privacidade e seus dados");
  await expect(card.getByTestId("privacy-notice")).toContainText("padrões mais rígidos");
  await expect(card.getByTestId("privacy-region").locator("option").first()).toHaveText("união europeia");
  await expect(card.getByTestId("privacy-notice")).toHaveAttribute("data-region", "unknown"); // the choice stays

  await page.getByTestId("lang-switch").click(); // es
  await expect(card.locator("h2")).toHaveText("tus datos se quedan en este dispositivo");
  await expect(panel.locator("summary")).toHaveText("privacidad y tus datos");

  await page.getByTestId("lang-switch").click(); // fr
  await expect(card.locator("h2")).toHaveText("vos données restent sur cet appareil");
  await expect(card.getByTestId("privacy-continue")).toHaveText("continuer");
  await expect(panel.locator("summary")).toHaveText("confidentialité et vos données");

  await page.getByTestId("lang-switch").click(); // en
  await expect(card.locator("h2")).toHaveText("your data stays on this device");

  // the panel's own texts follow too, after the consent is recorded
  await card.getByTestId("privacy-continue").click();
  await page.getByTestId("lang-switch").click(); // pt
  await openPanel(page);
  await expect(panel.getByTestId("privacy-export-json")).toHaveText("todos os meus dados (JSON)");
  await expect(panel.getByTestId("privacy-delete")).toHaveText("apagar todos os meus dados");
  await expect(panel.getByTestId("privacy-consent-status")).toContainText("você confirmou o aviso");
});

test("the about screen says wellness not medical, that MOQ1 receives nothing, and links the privacy policy", async ({ page }) => {
  await seedConsent(page);
  await page.goto("/");
  await connected(page);
  await page.getByTestId("about-app").locator("summary").click();
  await expect(page.getByTestId("about-app-wellness")).toContainText("not a medical device");
  await expect(page.getByTestId("about-app-receives")).toContainText("MOQ1 receives nothing");
  const link = page.getByTestId("about-privacy-policy");
  await expect(link).toHaveAttribute("href", "privacy-policy.html");
  await expect(link).toHaveAttribute("rel", /noopener/);
});

test("the webhook sends nothing until sharing is turned on, and withdrawing empties the outbox", async ({ page }) => {
  let status = 204;
  const hook = await fakeHook(page, () => status);
  await page.goto("/?brand=gym-chain");
  await connected(page);

  // 1. no consent at all: a finished workout is saved, and nothing is POSTed or queued
  await finishWorkout(page, 130);
  await page.waitForTimeout(1000);
  expect(hook.bodies).toHaveLength(0);
  expect(await stored(page, "outbox.v1")).toBeNull();

  // 2. confirm the notice without sharing: still nothing
  await page.getByTestId("privacy-first-run").getByTestId("privacy-continue").click();
  await finishWorkout(page, 131);
  await page.waitForTimeout(1000);
  expect(hook.bodies).toHaveLength(0);
  await page.getByTestId("tab-integrations").click();
  await expect(page.getByTestId("webhook-sharing-off")).toContainText("nothing is sent");
  await expect(page.getByTestId("webhook-host")).toHaveCount(0);
  await expect(page.getByTestId("webhook-retry")).toBeDisabled();

  // 3. turn sharing on in the panel: the next workout is POSTed (the tab redraws on its own)
  const panel = await openPanel(page);
  await panel.getByTestId("privacy-share-webhook").check();
  await expect(panel.getByTestId("privacy-consent-status")).toContainText("sharing is on");
  await expect(page.getByTestId("webhook-sharing-off")).toHaveCount(0);
  await expect(page.getByTestId("webhook-host")).toBeVisible();
  await finishWorkout(page, 132);
  await expect.poll(() => hook.bodies.length).toBe(1);
  expect((hook.bodies[0] as { workout: { maxHrSeen: number } }).workout.maxHrSeen).toBe(132);

  // 4. the server fails: the delivery waits in the outbox
  status = 500;
  await finishWorkout(page, 133);
  await expect.poll(() => hook.bodies.length).toBe(2);
  await page.getByTestId("tab-integrations").click();
  await expect(page.getByTestId("webhook-outbox")).toHaveAttribute("data-count", "1");

  // 5. withdraw: the queue is dropped and nothing more is sent
  await panel.getByTestId("privacy-share-webhook").uncheck();
  await expect(panel.getByTestId("privacy-consent-status")).toContainText("sharing is off");
  await expect(page.getByTestId("webhook-outbox")).toHaveAttribute("data-count", "0");
  await expect(page.getByTestId("webhook-sharing-off")).toBeVisible();
  const queued = JSON.parse((await stored(page, "outbox.v1")) as string);
  expect(queued.items).toEqual([]);
  status = 204;
  await page.getByTestId("tab-workouts").click();
  await finishWorkout(page, 134);
  await page.waitForTimeout(1000);
  expect(hook.bodies).toHaveLength(2);
  const record = JSON.parse((await stored(page, "privacy.v1")) as string);
  expect(record.log.map((e: { type: string }) => e.type)).toEqual(["acknowledged", "granted", "withdrawn"]);
});
