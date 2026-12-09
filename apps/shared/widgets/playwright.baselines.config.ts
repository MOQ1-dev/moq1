// Writes the pixel baselines of the platform you run it on (npm run baselines). Commit only the
// darwin ones; the folder is e2e/__screenshots__/<platform>/.
import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";
import type { Options } from "./e2e/fixtures.ts";

export default defineConfig<Options>({
  ...base,
  testMatch: "gallery.spec.ts",
  grep: /pixel baseline/,
  updateSnapshots: "all",
  retries: 0,
  reporter: "list",
  use: { ...base.use, writeBaselines: true },
});
