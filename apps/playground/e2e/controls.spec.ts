// The device controls panel ([C]): closed on load, simulated touches (single, double, long press) that
// reach the app as `device_report` button_event rows and show in the preview and on the drawing, the
// worn switch, the app asking the device to vibrate, four languages, a phone-sized screen.

import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page, query = "device=band-qc-01&view=2d&lang=en") => {
  await page.goto(`/playground/?${query}`);
  await expect(page.getByTestId("device-select")).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { moq1Playground?: unknown }).moq1Playground));
};

const rows = (page: Page, text: string) => page.getByTestId("log-row").filter({ hasText: text });

test("closed on load: no panel, no controls chunk requested", async ({ page }) => {
  const chunks: string[] = [];
  page.on("request", (r) => {
    if (/\/controls-[^/]*\.(js|css)$/.test(new URL(r.url()).pathname)) chunks.push(r.url());
  });
  await open(page);
  await expect(page.getByTestId("controls-root")).toBeHidden();
  await expect(page.getByTestId("controls-toggle")).toHaveAttribute("aria-pressed", "false");
  expect(chunks).toEqual([]);
});

test("[C] and the toggle open it, the close button closes it and gives the focus back", async ({ page }) => {
  await open(page);
  await page.keyboard.press("c");
  await expect(page.getByTestId("controls")).toBeVisible();
  await expect(page.getByTestId("controls-toggle")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("c");
  await expect(page.getByTestId("controls-root")).toBeHidden();
  await page.getByTestId("controls-toggle").click();
  await expect(page.getByTestId("controls")).toBeVisible();
  await page.getByTestId("controls-close").click();
  await expect(page.getByTestId("controls-root")).toBeHidden();
  await expect(page.getByTestId("controls-toggle")).toBeFocused();
});

test("a single tap: a button_event row in the log, the preview and the drawing show it, the app saw it", async ({ page }) => {
  await open(page);
  await page.getByTestId("controls-toggle").click();
  await expect(page.getByTestId("controls")).toContainText("simulated · not checked on a real device");
  await page.getByTestId("ctl-touch-single").click();
  await expect(rows(page, "button_event").first()).toBeVisible();
  await expect(page.getByTestId("st-touch")).toBeVisible();
  await expect(page.locator("[data-testid=view][data-touched]")).toHaveCount(1);
  await expect(page.getByTestId("ctl-seen")).toContainText("the app saw: single tap");
  await expect(page.getByTestId("ctl-err")).toHaveText("");
});

test("a double tap is two button_event reports; a long press is one", async ({ page }) => {
  await open(page);
  await page.getByTestId("controls-toggle").click();
  await page.getByTestId("ctl-touch-double").click();
  await expect(rows(page, "button_event")).toHaveCount(2);
  await page.getByTestId("ctl-touch-long_press").click();
  await expect(rows(page, "button_event")).toHaveCount(3);
});

test("worn off: the preview says not worn and the switch is off; on again undoes it", async ({ page }) => {
  await open(page);
  await page.getByTestId("controls-toggle").click();
  const alerts = page.locator('[data-testid="st-modules"] > [data-module="alerts"]');
  await expect(page.getByTestId("ctl-worn")).toBeChecked();
  await page.getByTestId("ctl-worn").uncheck();
  await expect(alerts).toContainText("the band is not worn");
  await expect(page.getByTestId("ctl-worn")).not.toBeChecked();
  await page.getByTestId("ctl-worn").check();
  await expect(alerts).not.toContainText("the band is not worn");
  await expect(page.getByTestId("ctl-worn")).toBeChecked();
});

test("a held value is not changed: a not-worn fault disables the switch", async ({ page }) => {
  await open(page);
  await page.getByTestId("controls-toggle").click();
  await page.getByTestId("fault-not_worn").click();
  await expect(page.getByTestId("ctl-worn")).toBeDisabled();
  await page.getByTestId("fault-not_worn").click();
  await expect(page.getByTestId("ctl-worn")).toBeEnabled();
});

test("find my device: an in row in the log, the find-device line, the drawing shakes", async ({ page }) => {
  await open(page);
  await page.getByTestId("controls-toggle").click();
  await page.getByTestId("ctl-find").click();
  await expect(rows(page, "find_device").first()).toBeVisible();
  await expect(page.getByTestId("find-device")).not.toHaveText("");
  await expect(page.getByTestId("ctl-blink")).toBeVisible(); // the band's spec has blink
});

for (const [lang, heading, tap] of [
  ["en", "device controls", "single tap"],
  ["pt", "controles do dispositivo", "toque simples"],
  ["es", "controles del dispositivo", "toque simple"],
  ["fr", "commandes de l’appareil", "tape simple"],
] as const) {
  test(`the panel speaks ${lang}`, async ({ page }) => {
    await open(page, `device=band-qc-01&view=2d&lang=${lang}`);
    await page.getByTestId("controls-toggle").click();
    await expect(page.getByTestId("controls").locator("h2")).toHaveText(heading);
    await expect(page.getByTestId("ctl-touch-single")).toHaveText(tap);
  });
}

test("at 390 px: no sideways scroll, touch targets at least 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await page.getByTestId("controls-toggle").click();
  await expect(page.getByTestId("controls")).toBeVisible();
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over).toBeLessThanOrEqual(1);
  for (const id of ["ctl-touch-single", "ctl-touch-double", "ctl-touch-long_press", "ctl-find", "controls-close"]) {
    const box = await page.getByTestId(id).boundingBox();
    expect(box?.height ?? 0, id).toBeGreaterThanOrEqual(43.5);
  }
});
