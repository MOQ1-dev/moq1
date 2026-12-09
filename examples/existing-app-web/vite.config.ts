import path from "node:path";
import { defineConfig } from "vite";

// Development only: the device twin refuses browser pages that are not its own, so the dev server
// forwards /twin/* to it and rewrites the Origin. Do not ship this to production.
const twinUrl = process.env.MOQ1_TWIN_URL ?? "ws://127.0.0.1:4242";
const twinOrigin = twinUrl.replace(/^ws/, "http");

export default defineConfig({
  server: {
    port: 5180,
    strictPort: true,
    // @moq1/sdk is linked from the MOQ1 checkout, outside this project folder.
    fs: { allow: [".", path.resolve("../../sdk")] },
    proxy: {
      "/twin": {
        target: twinUrl,
        ws: true,
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/twin/, ""),
        configure: (proxy) => {
          proxy.on("proxyReqWs", (req) => req.setHeader("Origin", twinOrigin));
        },
      },
    },
  },
});
