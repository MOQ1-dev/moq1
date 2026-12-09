import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

// The hosted app, as the site serves it: site/ (with `build:site` output under /app/) behind the
// headers of site/_headers, plus the embed test page from e2e-site/dist (not part of site/).
// `npm run e2e:site` builds both first.

const here = path.dirname(fileURLToPath(import.meta.url));
const ci = Boolean(process.env.CI);
const channel = process.env.PW_CHANNEL || undefined;
const port = 4181;

export default defineConfig({
  testDir: "e2e-site",
  testMatch: "*.spec.ts",
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: ci ? [["list"], ["html", { open: "never", outputFolder: "playwright-report-site" }]] : "list",
  outputDir: "test-results-site",
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], ...(channel ? { channel } : {}) } }],
  webServer: {
    command: `node ../playground/scripts/serve-site.mjs ${port} --fixtures e2e-site/dist`,
    cwd: here,
    url: `http://127.0.0.1:${port}/app/`,
    reuseExistingServer: !ci,
    timeout: 30_000,
  },
});
