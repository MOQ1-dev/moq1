// Serves the example brands from integrations/<id>/ so `?brand=<id>` works without copying files:
//   /brands/<id>.json        the brand file (integrations/<id>/brand.json)
//   /brands/<id>/<image>     its logo (an image file next to the brand file)
// In dev a middleware answers these paths; in the build the same files are emitted into dist/brands/.
// Only folders whose name is lower-case letters, digits and dashes and that hold a brand.json count
// (the receiver and other helper folders do not). Nothing else in the folder is served.

import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const ID = /^[a-z0-9-]+$/;
const IMAGE = /^[A-Za-z0-9._-]+\.(svg|png|jpg|jpeg|webp)$/;
const TYPES: Record<string, string> = {
  json: "application/json",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
};

export function exampleBrandIds(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && ID.test(e.name) && fs.existsSync(path.join(dir, e.name, "brand.json")))
    .map((e) => e.name)
    .sort();
}

/** Map a request path under /brands/ to a file in `dir`, or undefined. */
export function brandFile(dir: string, pathname: string): string | undefined {
  const m = /^\/brands\/([a-z0-9-]+)(?:\.json|\/([^/]+))$/.exec(pathname);
  if (!m) return undefined;
  const id = m[1] as string;
  if (!exampleBrandIds(dir).includes(id)) return undefined;
  const file = m[2];
  if (file === undefined) return path.join(dir, id, "brand.json");
  return IMAGE.test(file) ? path.join(dir, id, file) : undefined;
}

const VIRTUAL = "virtual:moq1-brands";

export function brandExamples(dir: string): Plugin {
  return {
    name: "moq1-brand-examples",
    // `import { BRAND_IDS } from "virtual:moq1-brands"`: the ids of the example brands, found here
    // (not typed into the app), so a new folder in integrations/ shows up in the brand picker.
    resolveId(id) {
      return id === VIRTUAL ? `\0${VIRTUAL}` : undefined;
    },
    load(id) {
      return id === `\0${VIRTUAL}` ? `export const BRAND_IDS = ${JSON.stringify(exampleBrandIds(dir))};` : undefined;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url ?? "").split("?")[0] ?? "";
        const file = pathname.startsWith("/brands/") ? brandFile(dir, pathname) : undefined;
        if (!file || !fs.existsSync(file)) return next();
        const ext = path.extname(file).slice(1).toLowerCase();
        res.setHeader("content-type", TYPES[ext] ?? "application/octet-stream");
        res.setHeader("cache-control", "no-cache");
        res.end(fs.readFileSync(file));
      });
    },
    generateBundle() {
      for (const id of exampleBrandIds(dir)) {
        this.emitFile({ type: "asset", fileName: `brands/${id}.json`, source: fs.readFileSync(path.join(dir, id, "brand.json")) });
        for (const name of fs.readdirSync(path.join(dir, id))) {
          if (IMAGE.test(name)) this.emitFile({ type: "asset", fileName: `brands/${id}/${name}`, source: fs.readFileSync(path.join(dir, id, name)) });
        }
      }
    },
  };
}
