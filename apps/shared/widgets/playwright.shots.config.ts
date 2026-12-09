// Writes the documentation screenshots, docs/design/widgets/<id>-clear.png and -night.png
// (npm run shots). Outside the e2e suite: it changes files in the repo.
import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";
import type { Options } from "./e2e/fixtures.ts";

export default defineConfig<Options>({
  ...base,
  testDir: "shots",
  retries: 0,
  reporter: "list",
});
