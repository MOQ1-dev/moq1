// The Playground contract, from the app's side: a page makes one shared twin host, puts it on
// window.moq1Playground and loads /app/?twin=parent&embed=1 in a same-origin iframe. The page is
// e2e-site/fixtures/embed.html, served by the test server only (it is not part of site/).

import { expect, test } from "@playwright/test";
import { watch } from "./watch";

test("the app connects to the parent's twin and shows what the parent sets", async ({ page, baseURL }) => {
  const seen = watch(page);
  await page.goto("/embed.html");
  const app = page.frameLocator("#app");
  await expect(app.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(app.getByTestId("device-id")).toBeVisible();

  // a value set on the parent's host shows up in the app
  await page.evaluate(() => window.testHost?.setField("heart_rate", 123));
  await expect(app.getByTestId("live-hr")).toHaveText("123");
  await page.evaluate(() => window.testHost?.setField("heart_rate", 88));
  await expect(app.getByTestId("live-hr")).toHaveText("88");

  // embedded: the page around owns the band source and the device
  await expect(app.getByTestId("mode-sim")).toHaveCount(0);
  await expect(app.getByTestId("mode-ble")).toHaveCount(0);
  await expect(app.getByTestId("device-picker")).toHaveCount(0);
  // and the language: the page's own switch drives it, so the app shows no second picker;
  // the brand picker stays, and it says it is simulated
  await expect(app.getByTestId("lang-switch")).toHaveCount(0);
  await expect(app.getByTestId("brand-picker")).toBeVisible();
  await expect(app.getByTestId("banner-simulated")).toBeVisible();

  expect(seen.origins()).toEqual([new URL(baseURL as string).origin]);
  expect(seen.sockets()).toEqual([]);
  expect(seen.violations()).toEqual([]);
  expect(seen.errors()).toEqual([]);
});

test("a fault injected on the parent's host drops the link in the app, which reconnects", async ({ page }) => {
  await page.goto("/embed.html");
  const app = page.frameLocator("#app");
  await expect(app.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.evaluate(() => window.testHost?.fault("disconnect", true));
  await expect(app.getByTestId("link-log")).toContainText("reconnecting");
  await expect(app.getByTestId("link-status")).toHaveAttribute("data-state", "connected"); // the host reconnects after about a second
  await page.evaluate(() => window.testHost?.setField("heart_rate", 101));
  await expect(app.getByTestId("live-hr")).toHaveText("101");
});

test("the parent's language message switches the app in place", async ({ page }) => {
  await page.goto("/embed.html");
  const app = page.frameLocator("#app");
  await expect(app.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.evaluate(() => {
    const frame = document.getElementById("app") as HTMLIFrameElement;
    frame.contentWindow?.postMessage({ type: "moq1:lang", lang: "es" }, location.origin);
  });
  await expect(app.locator("html")).toHaveAttribute("lang", "es");
  await expect(app.getByTestId("link-status")).toHaveText("conectado");
});

test("when its page goes away the app leaves no listeners on the parent's host", async ({ page }) => {
  await page.goto("/embed.html");
  const app = page.frameLocator("#app");
  await expect(app.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  const listeners = () =>
    page.evaluate(() => {
      const host = window.testHost as unknown as { notifyListeners: unknown[]; linkListeners: unknown[] };
      return [host.notifyListeners.length, host.linkListeners.length];
    });
  expect(await listeners()).toEqual([1, 1]);
  await page.evaluate(() => {
    (document.getElementById("app") as HTMLIFrameElement).src = "about:blank";
  });
  await expect.poll(listeners).toEqual([0, 0]);
});

test("without a parent twin the app says so and does not fall back to another source", async ({ page }) => {
  const seen = watch(page);
  await page.goto("/app/?twin=parent&embed=1");
  await expect(page.getByTestId("banner-failed-twin")).toBeVisible();
  await expect(page.getByTestId("banner-failed-twin")).toContainText("not available");
  await expect(page.getByTestId("link-status")).not.toHaveAttribute("data-state", "connected");
  expect(seen.sockets()).toEqual([]);
  expect(seen.twinPaths()).toEqual([]);
});

test("the app is not allowed in a frame of another origin: the header says same origin only", async ({ request }) => {
  const response = await request.get("/app/");
  expect(response.headers()["x-frame-options"]).toBe("SAMEORIGIN");
  expect(response.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
  // and the front door still cannot be framed at all
  const home = await request.get("/");
  expect(home.headers()["x-frame-options"]).toBe("DENY");
  expect(home.headers()["content-security-policy"]).toContain("frame-ancestors 'none'");
});
