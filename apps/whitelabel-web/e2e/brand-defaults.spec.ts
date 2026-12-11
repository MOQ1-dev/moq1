// What the brand file decides before the user does: the corner token on the source control, the
// language, and the device the picker starts on. The brand file is served by `page.route`.

import { expect, test, type Page } from "@playwright/test";
import { installMock, type MockOptions } from "./real-device-mock";

async function withBrand(page: Page, extra: Record<string, unknown>, mock: MockOptions = {}): Promise<void> {
  const brand = { name: "test brand", tagline: "", logo: "", features: ["live"], ...extra };
  await page.route("**/brand.json", (route) => route.fulfill({ json: brand }));
  // "connect real device" is shown only where web bluetooth exists: the CI's chromium has none,
  // so every test here gets the mocked one
  await page.addInitScript(installMock, mock);
}

test("the source control follows the brand's corners", async ({ page }) => {
  await withBrand(page, { corners: "round" });
  await page.goto("/?lang=en");
  // `round` sets the small radius to 10px; the control used to ignore it (0). The bar is redrawn
  // on every link and battery update, so read it with a retrying assertion, not a one-off read.
  await expect(page.getByTestId("mode-ble")).toHaveCSS("border-top-left-radius", "10px");
});

test("the brand's language is the default, ?lang= wins, and the URL is left alone", async ({ page }) => {
  await withBrand(page, { lang: "pt" });
  await page.goto("/");
  await expect(page.getByTestId("mode-ble")).toHaveText("conectar dispositivo real");
  expect(new URL(page.url()).search).toBe("");
  await page.goto("/?lang=fr");
  await expect(page.getByTestId("mode-ble")).toHaveText("connecter un appareil réel");
});

test("the picker starts on the brand's device when the advertisement could not be read", async ({ page }) => {
  // no watchAdvertisements (most Chrome builds): nothing names a category, so the brand decides.
  // the brand asks for a ring (fee7 + manufacturer data), so the mocked unit is a ring on the air:
  // the chooser lists only a unit that fits the filter
  await withBrand(page, { device: "ring-qc-01" }, { noWatch: true, advertise: "ring" });
  await page.goto("/?lang=en");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.getByTestId("mode-ble").click();
  await page.getByTestId("real-continue").click();
  await expect(page.getByTestId("device-picker")).toHaveValue("ring-qc-01");
});
