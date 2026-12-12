import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");

// The 3D band and ring are drawn in code (src/views/band.ts, ring.ts): there is no model file.
export default defineConfig({
  base: "/playground/",
  publicDir: false,
  // The twin and the SDK are TypeScript sources in this repo (no install needed); tsconfig.json
  // has the same two entries under `paths`.
  resolve: {
    alias: {
      "@moq1/sdk": path.join(repoRoot, "sdk/ts/src/index.ts"),
      "@moq1/twin": path.join(repoRoot, "twin/ts/src/index.ts"),
      "@moq1/widgets": path.join(repoRoot, "apps/shared/widgets/src/index.ts"),
    },
  },
  server: { port: 5174, strictPort: true, fs: { allow: [repoRoot] } },
  build: {
    target: "es2022",
    outDir: "../../site/playground",
    emptyOutDir: false,
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        // a shared chunk made of a generated SDK table (capabilities, measures) is named sdk-*, so it is
        // never taken for a panel's own chunk (e2e checks "measures-*" is not loaded at start;
        // scripts/check-size.mjs counts sdk-* with the twin chunk)
        chunkFileNames: (chunk) => {
          const ids = (chunk.moduleIds ?? []).map((id) => id.replace(/\\/g, "/"));
          const sdkTable = ids.length > 0 && ids.every((id) => id.includes("/sdk/ts/src/generated/"));
          return sdkTable ? "assets/sdk-[name]-[hash].js" : "assets/[name]-[hash].js";
        },
      },
    },
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    exclude: ["**/node_modules/**"],
  },
});
