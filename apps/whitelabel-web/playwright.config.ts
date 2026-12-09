import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const ci = Boolean(process.env.CI);

// Local runs on a machine where the bundled Chromium cannot be downloaded: PW_CHANNEL=chrome uses
// the installed Chrome. CI uses the bundled Chromium.
const channel = process.env.PW_CHANNEL || undefined;

export default defineConfig({
  testDir: "e2e",
  // One twin, one band: tests share it, so they run one after another.
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: ci ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], ...(channel ? { channel } : {}) } }],
  webServer: [
    {
      // The twin, from the repo root (it needs the specs there).
      command: "uv run moq1 twin band-qc-01 --port 4242",
      cwd: repoRoot,
      url: "http://127.0.0.1:4242/",
      reuseExistingServer: !ci,
      timeout: 60_000,
    },
    {
      command: "npm run dev",
      cwd: here,
      url: "http://localhost:5173/",
      reuseExistingServer: !ci,
      timeout: 60_000,
    },
  ],
});
