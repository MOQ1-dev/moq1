import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  resolve: { alias: { "@moq1/sdk": path.resolve(here, "../../sdk/ts/src/index.ts") } },
  test: { environment: "node", include: ["test/**/*.test.ts"] },
});
