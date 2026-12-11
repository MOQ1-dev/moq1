// The measurements settings screen against the real twin: open it, turn SpO2 off, and see that the
// state shown is the one the twin reads back. Turn it on again so the twin is left as it was.

import { expect, test } from "@playwright/test";
import { resetTwin } from "./twin";

test.beforeEach(async () => {
  await resetTwin();
});

test("the measurements panel is closed at start and the live screen is as before", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("tab-live")).toBeVisible();
  await expect(page.getByTestId("measurements")).toBeVisible();
  await expect(page.getByTestId("measurements")).not.toHaveAttribute("open", "");
  await expect(page.getByTestId("measures-row-spo2")).toBeHidden();
});

test("turn SpO2 off and read it back from the twin", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.getByTestId("measurements-summary").click();

  // the notice shows because estimates are listed; medical ones are not listed
  await expect(page.getByTestId("measures-disclaimer")).toContainText("estimates from a consumer wearable");
  await expect(page.getByTestId("measures-row-blood_pressure")).toHaveCount(0);
  await expect(page.getByTestId("measures-row-menstruation")).toHaveCount(0);

  const row = page.getByTestId("measures-row-spo2");
  await expect(row).toHaveAttribute("data-state", "on");
  await expect(page.getByTestId("measures-estimate-spo2")).toHaveText("estimate, not medical");
  await expect(page.getByTestId("measures-chip-spo2")).toHaveText("unverified");

  await page.getByTestId("measures-switch-spo2").uncheck();
  await expect(row).toHaveAttribute("data-state", "off"); // set only after the read-back
  await expect(page.getByTestId("measures-state-spo2")).toHaveText("off");

  // reopening reads it again from the twin: still off
  await page.getByTestId("measurements-summary").click();
  await page.getByTestId("measurements-summary").click();
  await expect(page.getByTestId("measures-row-spo2")).toHaveAttribute("data-state", "off");

  await page.getByTestId("measures-switch-spo2").check();
  await expect(page.getByTestId("measures-row-spo2")).toHaveAttribute("data-state", "on");
});

test("it works at 360 px wide and in french", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("/?lang=fr");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.getByTestId("measurements-summary").click();
  await expect(page.getByTestId("measures-estimate-spo2")).toHaveText("estimation, non médicale");
  await expect(page.getByTestId("measures-chip-spo2")).toHaveText("non vérifié");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});
