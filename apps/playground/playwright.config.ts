import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const ci = Boolean(process.env.CI);
// PW_PORT lets two checkouts run their e2e at the same time (each serves its own site/ folder).
const port = Number(process.env.PW_PORT) || 4180;

// Local runs where the bundled Chromium cannot be downloaded: PW_CHANNEL=chrome uses the installed
// Chrome. CI uses the bundled Chromium.
const channel = process.env.PW_CHANNEL || undefined;

export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  workers: ci ? 2 : undefined,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(channel ? { channel } : {}),
        // WebGL in a headless machine with no GPU: the software renderer.
        launchOptions: {
          args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
        },
      },
    },
  ],
  webServer: {
    // The repo's site/ folder with the rules of site/_headers applied (the real Content-Security-Policy).
    command: `node scripts/serve-site.mjs ${port}`,
    cwd: here,
    url: `http://127.0.0.1:${port}/playground/`,
    reuseExistingServer: !ci,
    timeout: 30_000,
  },
});
