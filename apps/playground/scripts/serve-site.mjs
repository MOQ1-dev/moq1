// Tiny static server for the repo's site/ folder, with the rules from site/_headers applied the
// way Cloudflare does (for "/*" and "/prefix/*" rules; "! Name" detaches an earlier value).
// Use it to test the Playground under the real Content-Security-Policy:
//   node apps/playground/scripts/serve-site.mjs [port] [--fixtures <dir>]      (default 4180)
// `--fixtures` serves one more folder at the root, behind site/ (test pages that are not shipped).
// Also importable: `import { startServer } from "./serve-site.mjs"`.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const SITE = path.resolve(here, "../../../site");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".glb": "model/gltf-binary",
  ".txt": "text/plain; charset=utf-8",
};

export function parseHeaders(text) {
  const rules = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      rules.push({ pattern: line.trim(), lines: [] });
    } else if (line.trim().startsWith("!")) {
      rules.at(-1).lines.push({ detach: line.trim().slice(1).trim().toLowerCase() });
    } else {
      const i = line.indexOf(":");
      rules.at(-1).lines.push({ name: line.slice(0, i).trim(), value: line.slice(i + 1).trim() });
    }
  }
  return rules;
}

function matches(pattern, urlPath) {
  if (pattern.endsWith("*")) return urlPath.startsWith(pattern.slice(0, -1));
  return urlPath === pattern;
}

export function headersFor(rules, urlPath) {
  const out = new Map(); // lower-case name -> [name, value]
  for (const rule of rules) {
    if (!matches(rule.pattern, urlPath)) continue;
    for (const l of rule.lines) {
      if (l.detach) out.delete(l.detach);
      else {
        const key = l.name.toLowerCase();
        const prev = out.get(key);
        out.set(key, [l.name, prev ? prev[1] + ", " + l.value : l.value]);
      }
    }
  }
  return [...out.values()];
}

/** The file a URL path maps to under `dir` (a directory maps to its index.html), or undefined. */
function fileIn(dir, urlPath) {
  const file = path.join(dir, path.normalize(urlPath));
  if (file !== dir && !file.startsWith(dir + path.sep)) return "forbidden";
  if (!fs.existsSync(file)) return undefined;
  if (fs.statSync(file).isDirectory()) {
    const index = path.join(file, "index.html");
    return fs.existsSync(index) ? index : undefined;
  }
  return file;
}

/** `fixtures` is an optional extra folder served at the root, behind site/ (a file in site/ wins).
 *  Tests use it for pages that must exist at the site's origin but are not part of the site. */
export function startServer({ port = 4180, root = SITE, fixtures = undefined } = {}) {
  const rules = parseHeaders(fs.readFileSync(path.join(root, "_headers"), "utf8"));
  const dirs = fixtures ? [root, path.resolve(fixtures)] : [root];
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
    const found = dirs.map((dir) => fileIn(dir, urlPath));
    if (found.includes("forbidden")) {
      res.writeHead(403).end();
      return;
    }
    const file = found.find((f) => f !== undefined);
    if (!file) {
      res.writeHead(404).end("not found");
      return;
    }
    const headers = Object.fromEntries(headersFor(rules, urlPath));
    headers["Content-Type"] = TYPES[path.extname(file)] ?? "application/octet-stream";
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

// run as a script? compare real paths: under a linked folder (/tmp on macOS is /private/tmp) the two
// spellings differ, and a plain string compare made the server exit silently.
function realOrSame(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

if (process.argv[1] && realOrSame(path.resolve(process.argv[1])) === realOrSame(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const at = args.indexOf("--fixtures");
  const fixtures = at >= 0 ? args.splice(at, 2)[1] : undefined;
  const port = Number(args[0] ?? 4180);
  await startServer({ port, fixtures });
  console.log("serve-site: http://127.0.0.1:" + port + "/ (site/ with _headers applied)");
}
