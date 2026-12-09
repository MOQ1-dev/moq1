import { defineConfig, devices } from "@playwright/test";
import type { Options } from "./e2e/fixtures.ts";

const ci = Boolean(process.env.CI);
// PW_PORT lets two checkouts run their e2e at the same time.
const port = Number(process.env.PW_PORT) || 4190;
// Local runs where the bundled Chromium cannot be downloaded: PW_CHANNEL=chrome uses the installed
// Chrome. CI uses the bundled Chromium.
const channel = process.env.PW_CHANNEL || undefined;

export default defineConfig<Options>({
  testDir: "e2e",
  // Pixel baselines are per platform. Only darwin baselines are committed; elsewhere the pixel
  // tests skip themselves (see e2e/gallery.spec.ts) and nothing is written into the repo.
  snapshotPathTemplate: "{testDir}/__screenshots__/{platform}/{arg}{ext}",
  fullyParallel: true,
  workers: ci ? 2 : undefined,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
    // the same page everywhere: fixed viewport, time zone, locale and no motion
    viewport: { width: 1100, height: 900 },
    timezoneId: "UTC",
    locale: "en-US",
    reducedMotion: "reduce",
    colorScheme: "light",
    deviceScaleFactor: 1,
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], ...(channel ? { channel } : {}) },
    },
  ],
  webServer: {
    command: `npx vite --config vite.config.ts --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}/`,
    reuseExistingServer: !ci,
    timeout: 30_000,
  },
});
