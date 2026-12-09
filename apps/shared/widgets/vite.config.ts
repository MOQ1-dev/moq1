import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "../../..");

// The gallery page: every widget, once per theme. Not part of the shipped package.
export default defineConfig({
  root: path.join(here, "gallery"),
  publicDir: false,
  server: { host: "127.0.0.1", port: 5175, strictPort: true, fs: { allow: [repoRoot] } },
  build: {
    target: "es2022",
    outDir: path.join(here, "dist/gallery"),
    emptyOutDir: true,
  },
});
