// Build check: the built app must not name any origin it could talk to besides this machine.
//
//   node scripts/check-origins.mjs dist
//   node scripts/check-origins.mjs ../../site/app
//
// It reads every text file of the built folder (js, css, html, json, svg, webmanifest, txt) and
// looks for http://, https://, ws:// and wss:// URLs. Any origin that is not on the allow-list
// below fails the build: the app promises no analytics, no telemetry and no third-party requests.
// The allow-list holds only (1) the local twin and the local receiver and (2) identifiers that are
// written down but never fetched.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const TEXT_EXTENSIONS = [".js", ".mjs", ".css", ".html", ".json", ".svg", ".webmanifest", ".txt"];

/** What may appear. Each entry says why it is safe. `test` gets the host and the whole URL. */
export const ALLOWED = [
  {
    // the Python twin on this machine and the local webhook receiver (integrations/receiver)
    why: "localhost and 127.0.0.1: the local twin and the local receiver",
    test: (host) => host === "localhost" || host === "127.0.0.1",
  },
  {
    // XML and SVG namespaces are names, not addresses: the browser never requests them
    why: "XML, SVG and XLink namespace identifiers under www.w3.org, never fetched",
    test: (host, url) => host === "www.w3.org" && /^https?:\/\/www\.w3\.org\/(2000\/svg|1999\/xhtml|1999\/xlink|XML\/1998\/namespace|2000\/xmlns\/?)$/.test(url),
  },
  {
    // the `$schema` of a JSON Schema file names the meta-schema; nothing loads it at run time
    why: "JSON Schema `$schema` identifier under json-schema.org, never fetched",
    test: (host, url) => host === "json-schema.org" && /^https:\/\/json-schema\.org\/draft\/[0-9-]+\/schema#?$/.test(url),
  },
];
// the spec's citations of community projects and the brand schema's `$id` are not allowed here:
// vite.no-urls-plugin.ts keeps them out of the bundle.

// scheme://authority, not preceded by a letter (so "news://" is not "ws://"); the path runs to a delimiter
const URL_PATTERN = /(?<![A-Za-z0-9+.-])(?:https?|wss?):\/\/[^\s"'`<>\\)}]+/g;
const AUTHORITY = /^(?:[^@]*@)?(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9][A-Za-z0-9.-]*)(?::\d+)?$/;

/** The host of a URL found in text, or null when what follows the scheme is not an address (a
 *  regular expression or a template that happens to contain "https://"). */
export function hostOf(url) {
  const rest = url.slice(url.indexOf("//") + 2);
  const authority = rest.split(/[/?#]/, 1)[0] ?? "";
  const m = AUTHORITY.exec(authority);
  return m ? (m[1] ?? "").toLowerCase() : null;
}

/** URLs in a text that are not allowed, each once. A trailing dot, comma or semicolon is not part of the URL. */
export function badUrls(text) {
  const found = new Set();
  for (const match of text.matchAll(URL_PATTERN)) {
    const url = match[0].replace(/[.,;:!?]+$/, "");
    const host = hostOf(url);
    if (host === null) continue;
    if (ALLOWED.some((a) => a.test(host, url))) continue;
    found.add(url);
  }
  return [...found];
}

function* textFiles(dir) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) yield* textFiles(full);
    else if (TEXT_EXTENSIONS.includes(path.extname(name).toLowerCase())) yield full;
  }
}

/** Scan a built folder. Returns the files read and the offending URLs by file. */
export function scanDir(dir) {
  let scanned = 0;
  const violations = [];
  for (const file of textFiles(dir)) {
    scanned += 1;
    for (const url of badUrls(readFileSync(file, "utf8"))) violations.push({ file: path.relative(dir, file), url });
  }
  return { scanned, violations };
}

function main(argv) {
  const dir = argv[2];
  if (!dir) {
    console.error("usage: node scripts/check-origins.mjs <built folder>");
    return 2;
  }
  let result;
  try {
    result = scanDir(dir);
  } catch (err) {
    console.error(`origin check: cannot read ${dir}: ${err.message}`);
    return 2;
  }
  if (result.scanned === 0) {
    console.error(`origin check: no text files found in ${dir} (was the build run?)`);
    return 2;
  }
  if (result.violations.length > 0) {
    console.error(`origin check FAILED: ${result.violations.length} external URL(s) in ${dir}`);
    for (const v of result.violations) console.error(`  ${v.file}: ${v.url}`);
    console.error("the app must not name any origin except localhost and 127.0.0.1 (see scripts/check-origins.mjs).");
    return 1;
  }
  console.log(`origin check ok: ${result.scanned} files in ${dir}, no external origin`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv);
