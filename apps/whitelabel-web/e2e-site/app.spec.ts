// The hosted app (site/app/, built with `build:site`), served by the static server with the
// headers of site/_headers: the simulated band is a twin that runs in the page, nothing leaves the
// origin, and the Content-Security-Policy is never broken.

import { expect, test } from "@playwright/test";
import { watch } from "./watch";

test("loads, connects to the in-browser twin and shows a live heart rate, all on its own origin", async ({ page, baseURL }) => {
  const seen = watch(page);
  const response = await page.goto("/app/");
  // the rule of site/_headers for /app/* is what the page was served with
  const csp = response?.headers()["content-security-policy"] ?? "";
  expect(csp).toContain("frame-ancestors 'self'");
  expect(csp).toContain("connect-src 'self'");
  expect(csp).not.toMatch(/unsafe-|https?:/);
  expect(response?.headers()["x-frame-options"]).toBe("SAMEORIGIN");

  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("device-id")).toBeVisible();
  await expect(page.getByTestId("tab-live")).toBeVisible();
  // the resting recording drives the heart rate
  await expect(page.getByTestId("live-hr")).toHaveText(/^\d{2,3}$/);

  // always says what it is
  await expect(page.getByTestId("banner-simulated")).toBeVisible();
  await expect(page.getByTestId("banner-simulated")).toContainText("simulated band");

  // no request left the origin, no socket was opened, nothing asked for the Python twin
  expect(seen.origins()).toEqual([new URL(baseURL as string).origin]);
  expect(seen.sockets()).toEqual([]);
  expect(seen.twinPaths()).toEqual([]);
  expect(seen.violations()).toEqual([]);
  expect(seen.errors()).toEqual([]);
});

test("the twin's code is a separate chunk, loaded after the page", async ({ page }) => {
  const scripts: string[] = [];
  page.on("request", (r) => {
    if (r.resourceType() === "script") scripts.push(new URL(r.url()).pathname);
  });
  await page.goto("/app/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  expect(scripts.length).toBeGreaterThan(1);
  expect(scripts.every((s) => s.startsWith("/app/assets/"))).toBe(true);
});

test("the language switcher changes the interface in place and keeps the link", async ({ page }) => {
  const seen = watch(page);
  await page.goto("/app/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("mode-sim")).toHaveText("simulated");
  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("lang-switch")).toHaveText("PT-BR");
  await expect(page.getByTestId("mode-sim")).toHaveText("simulada");
  await expect(page.getByTestId("link-status")).toHaveText("conectado");
  await expect(page.getByTestId("banner-simulated")).toContainText("pulseira simulada");
  expect(new URL(page.url()).searchParams.get("lang")).toBe("pt");
  await expect(page.getByTestId("live-hr")).toHaveText(/^\d{2,3}$/);
  expect(seen.violations()).toEqual([]);
});

test("?lang= and ?device= are honoured", async ({ page }) => {
  await page.goto("/app/?lang=fr&device=not-a-device");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByTestId("mode-sim")).toHaveText("simulé");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected"); // unknown device: the default band
});

test("the brand picker lists the default and the three example brands and switches brand", async ({ page, baseURL }) => {
  const seen = watch(page);
  await page.goto("/app/");
  const picker = page.getByTestId("brand-picker");
  await expect(picker).toBeVisible();
  await expect(picker.locator("option")).toHaveCount(4);
  await expect(page.getByTestId("brand-picker").locator("option").first()).toHaveText("default brand");
  await expect(page.locator(".brand strong")).toHaveText("wellness demo");

  await picker.selectOption("gym-chain");
  await page.waitForURL(/brand=gym-chain/);
  await expect(page.locator(".brand strong")).toHaveText("peak pulse gyms");
  await expect(page.getByTestId("brand-picker")).toHaveValue("gym-chain");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  // the brand's logo is served from the app's own folder
  const logo = page.locator(".brand img");
  await expect(logo).toHaveAttribute("src", "brands/gym-chain/logo.svg");
  await expect.poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  await page.getByTestId("brand-picker").selectOption("");
  await page.waitForFunction(() => !location.search.includes("brand="));
  await expect(page.locator(".brand strong")).toHaveText("wellness demo");
  expect(seen.origins()).toEqual([new URL(baseURL as string).origin]);
  expect(seen.violations()).toEqual([]);
});

test("a brand that is not shipped is ignored with a note", async ({ page }) => {
  await page.goto("/app/?brand=nope");
  await expect(page.getByTestId("banner-note-brand.notShipped")).toBeVisible();
  await expect(page.locator(".brand strong")).toHaveText("wellness demo");
});

test("Real band stays available for a desktop Chrome with a band; the source toggle is there", async ({ page }) => {
  // chromium on linux CI has no web bluetooth: a stub stands in for desktop chrome's (never called)
  await page.addInitScript(() => {
    const bluetooth = { requestDevice: async () => Promise.reject(Object.assign(new Error("NotFoundError"), { name: "NotFoundError" })) };
    Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => bluetooth });
  });
  await page.goto("/app/");
  await expect(page.getByTestId("mode-sim")).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("mode-ble")).toBeVisible();
  await expect(page.getByTestId("mode-ble")).toHaveText("connect real device");
});

test("the hosted app shows the notice before the chooser, and a closed chooser stays on the twin, with no CSP violation", async ({ page, baseURL }) => {
  const seen = watch(page);
  await page.addInitScript(() => {
    const bluetooth = {
      calls: 0,
      requestDevice: async () => {
        bluetooth.calls += 1;
        throw Object.assign(new Error("NotFoundError"), { name: "NotFoundError" });
      },
    };
    Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => bluetooth });
  });
  await page.goto("/app/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.getByTestId("mode-ble").click();
  await expect(page.getByTestId("real-notice")).toBeFocused();
  expect(await page.evaluate(() => (navigator as unknown as { bluetooth: { calls: number } }).bluetooth.calls)).toBe(0);
  await page.getByTestId("real-continue").click();
  await expect(page.getByTestId("banner-real-cancelled")).toBeVisible();
  await expect(page.getByTestId("banner-simulated")).toBeVisible();
  await expect(page.getByTestId("live-hr")).toHaveText(/^\d{2,3}$/);
  expect(seen.origins()).toEqual([new URL(baseURL as string).origin]);
  expect(seen.violations()).toEqual([]);
});

test("the hosted app hides the control where the browser has no web bluetooth, and says why", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => undefined }));
  await page.goto("/app/");
  await expect(page.getByTestId("real-unsupported")).toContainText("no web bluetooth");
  await expect(page.getByTestId("mode-ble")).toHaveCount(0);
});

test("fits a 360 px phone", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/app/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("brand-picker")).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
