// A full workout against the real twin (no mock): connect, start, follow the heart rate as the twin
// changes it, survive a dropped link, stop, read the summary and find it in History.

import { expect, test } from "@playwright/test";
import { fault, resetTwin, setField } from "./twin";

test.beforeEach(async () => {
  await resetTwin();
});

test.afterEach(async () => {
  await resetTwin();
});

test("connects to the twin and shows live heart rate", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("device-id")).toContainText("band-qc-01");
  await expect(page.getByTestId("tab-live")).toBeVisible();
});

test("a full workout: live heart rate, a dropped link, summary and history", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");

  await page.getByTestId("tab-workouts").click();
  await page.getByTestId("workout-start").click();
  await expect(page.getByTestId("workout-stop")).toBeVisible();

  // the twin's heart rate shows up, and follows changes made on its control socket
  await setField("heart_rate", 120);
  await expect(page.getByTestId("workout-hr")).toHaveText("120");
  await expect(page.getByTestId("workout-zone")).toHaveAttribute("data-zone", /^[0-5]$/);
  await setField("heart_rate", 180); // about 95 percent (180/190 = 94.7) of the brand's maximum of 190: zone 5
  await expect(page.getByTestId("workout-hr")).toHaveText("180");
  await expect(page.getByTestId("workout-zone")).toContainText("zone 5");

  // drop the link mid-workout: the workout shows a gap, the app reconnects and the workout carries on
  await fault("disconnect", true);
  await expect(page.getByTestId("workout-gap")).toBeVisible();
  await expect(page.getByTestId("link-log")).toContainText("reconnecting");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("workout-stop")).toBeVisible();

  // readings resume after the reconnect (the measurement is started again)
  await setField("heart_rate", 140);
  await expect(page.getByTestId("workout-hr")).toHaveText("140");

  // time accrues in the held zone (zone 3 at 140 of 190), then stop
  await expect(page.getByTestId("zone-time-3")).not.toHaveText("0:00");
  await page.getByTestId("workout-stop").click();
  const summary = page.getByTestId("workout-summary");
  await expect(summary).toBeVisible();
  await expect(page.getByTestId("summary-duration")).not.toHaveText("0:00");
  await expect(page.getByTestId("summary-max-hr")).toHaveText("180");
  await expect(page.getByTestId("summary-avg-hr")).not.toHaveText("--");
  await expect(page.getByTestId("summary-gaps")).toContainText(/dropped \d+ time/);

  // the workout is in History
  await page.getByTestId("tab-history").click();
  await expect(page.getByTestId("history-workout")).toHaveCount(1);
  await expect(page.getByTestId("history-workout")).toContainText("highest 180 bpm");
});

test("low battery shows a banner while the workout keeps running and is saved", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.getByTestId("tab-workouts").click();
  await page.getByTestId("workout-start").click();
  await expect(page.getByTestId("workout-stop")).toBeVisible();
  await setField("heart_rate", 130);
  await expect(page.getByTestId("workout-hr")).toHaveText("130");

  await fault("low_battery", true);
  await expect(page.getByTestId("banner-low-battery")).toBeVisible();

  // the workout is not interrupted: readings keep coming and Stop still works
  await expect(page.getByTestId("workout-stop")).toBeVisible();
  await setField("heart_rate", 135);
  await expect(page.getByTestId("workout-hr")).toHaveText("135");
  await page.getByTestId("workout-stop").click();
  await expect(page.getByTestId("workout-summary")).toBeVisible();

  await page.getByTestId("tab-history").click();
  await expect(page.getByTestId("history-workout")).toHaveCount(1);
});

test("not worn shows a warning during a workout", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.getByTestId("tab-workouts").click();
  await page.getByTestId("workout-start").click();
  await expect(page.getByTestId("workout-stop")).toBeVisible();
  await fault("not_worn", true);
  await expect(page.getByTestId("workout-warning")).toBeVisible();
  await fault("not_worn", false);
  await page.getByTestId("workout-stop").click();
  await expect(page.getByTestId("workout-summary")).toBeVisible();
});
