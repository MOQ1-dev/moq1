import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin, ProxyOptions } from "vite";
import { defineConfig } from "vitest/config";
import { brandExamples } from "./vite.brands-plugin.ts";
import { noExternalUrls } from "./vite.no-urls-plugin.ts";
import { sdkGenerated } from "./vite.sdk-plugin.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../..");
const sdkSrc = path.join(repoRoot, "sdk/ts/src");

// Where the twin listens. The browser never talks to it directly: the twin only accepts its own
// Origin, so the dev and preview servers proxy "/twin/*" to it and rewrite the Origin header.
const twinUrl = process.env.MOQ1_TWIN_URL ?? "ws://127.0.0.1:4242";
const twinOrigin = new URL(twinUrl.replace(/^ws/, "http")).origin;

const twinProxy: Record<string, ProxyOptions> = {
  "/twin": {
    target: twinUrl,
    ws: true,
    changeOrigin: true,
    rewrite: (p) => p.replace(/^\/twin/, ""),
    configure: (proxy) => {
      proxy.on("proxyReqWs", (proxyReq) => {
        proxyReq.setHeader("Origin", twinOrigin);
      });
    },
  },
};

// Optional: another generated SDK data folder (the fake-device proof sets this).
const generatedOverride = process.env.MOQ1_SDK_GENERATED || undefined;

// The hosted copy on moq1.dev is a page of MOQ1's own site, so its browser tab shows the site's
// favicon set (same origin, files in site/). Every other build, a fork's included, keeps the
// brand's own `logo.svg` icon: the MOQ1 mark is not part of the open licences (brand/README.md).
const SITE_FAVICONS = [
  '<link rel="icon" href="/favicon.ico" sizes="48x48">',
  '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
  '<link rel="manifest" href="/site.webmanifest">',
].join("\n    ");

export const siteFavicons = (mode: string): Plugin => ({
  name: "moq1-site-favicons",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler: (html) => (mode === "site" ? html.replace(/<link rel="icon"[^>]*>/, SITE_FAVICONS) : html),
  },
});

// `vite build --mode site` is the hosted app: it runs its own twin in the browser (.env.site) and
// is served by the front door's site/ folder under /app/ (pure build output, gitignored).
export default defineConfig(({ mode }) => ({
  plugins: [
    siteFavicons(mode),
    sdkGenerated(sdkSrc, generatedOverride),
    brandExamples(path.join(repoRoot, "integrations")),
    noExternalUrls(sdkSrc, path.join(here, "brand.schema.json")),
  ],
  resolve: {
    alias: {
      "@moq1/sdk": path.join(sdkSrc, "index.ts"),
      "@moq1/twin": path.join(repoRoot, "twin/ts/src/index.ts"),
      "@moq1/widgets": path.join(repoRoot, "apps/shared/widgets/src/index.ts"),
    },
  },
  base: mode === "site" ? "/app/" : "/",
  server: { port: 5173, strictPort: true, proxy: twinProxy, fs: { allow: [repoRoot] } },
  preview: { port: 4173, strictPort: true, proxy: twinProxy },
  build: {
    target: "es2022",
    chunkSizeWarningLimit: 1500,
    ...(mode === "site" ? { outDir: path.join(repoRoot, "site/app"), emptyOutDir: true } : {}),
  },
  test: {
    environment: "node",
    // The cache is keyed on file content, not on MOQ1_SDK_GENERATED: a run against the real SDK
    // data would be reused by the fake-device run. The suite is small, so no cache costs nothing.
    fsModuleCache: false,
    include: generatedOverride ? ["test/fake-device.test.ts"] : ["test/**/*.test.ts"],
    exclude: generatedOverride ? [] : ["test/fake-device.test.ts", "**/node_modules/**"],
  },
}));
