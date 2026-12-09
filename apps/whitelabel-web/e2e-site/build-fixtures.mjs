// Builds the embed test page into e2e-site/dist/ (gitignored): embed.html and embed.js, with the
// same @moq1/sdk and @moq1/twin aliases as the app. The static server serves that folder behind
// site/ (see apps/playground/scripts/serve-site.mjs --fixtures); nothing here is added to site/.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");
const out = path.join(here, "dist");

await build({
  configFile: false,
  root: here,
  logLevel: "warn",
  resolve: {
    alias: {
      "@moq1/sdk": path.join(repoRoot, "sdk/ts/src/index.ts"),
      "@moq1/twin": path.join(repoRoot, "twin/ts/src/index.ts"),
    },
  },
  build: {
    outDir: out,
    emptyOutDir: true,
    target: "es2022",
    lib: { entry: path.join(here, "fixtures/embed.ts"), formats: ["es"], fileName: () => "embed.js" },
  },
});
fs.copyFileSync(path.join(here, "fixtures/embed.html"), path.join(out, "embed.html"));
console.log("e2e-site fixtures built in " + out);
