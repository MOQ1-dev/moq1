// The build check that keeps third-party origins out of the built app (scripts/check-origins.mjs).

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { badUrls, hostOf, scanDir } from "../scripts/check-origins.mjs";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A fake built folder: { "assets/app.js": "text", ... }. */
function build(files: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "origins-"));
  made.push(dir);
  for (const [name, text] of Object.entries(files)) {
    const full = path.join(dir, name);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return dir;
}

describe("badUrls", () => {
  it("fails on any external http, https, ws or wss origin", () => {
    for (const url of ["https://cdn.example.com/lib.js", "http://tracker.example.com/p", "wss://live.example.com/socket", "ws://example.org:9000/x"]) {
      expect(badUrls(`fetch("${url}")`), url).toEqual([url]);
    }
  });

  it("lets the local twin and the local receiver through, on any port", () => {
    const text = 'new WebSocket("ws://127.0.0.1:4242/ble"); fetch("http://localhost:8787/gym"); "http://127.0.0.1/x"';
    expect(badUrls(text)).toEqual([]);
  });

  it("lets identifiers that are never fetched through: namespaces and JSON-schema ids", () => {
    const text = [
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">',
      '{"$schema": "https://json-schema.org/draft/2020-12/schema"}',
    ].join("\n");
    expect(badUrls(text)).toEqual([]);
  });

  it("does not let the spec's citations or the brand schema's $id through: the build plugin removes them", () => {
    expect(badUrls('{"url":"https://github.com/tahnok/colmi_r02_client"}')).toHaveLength(1);
    expect(badUrls('{"$id": "https://github.com/MOQ1-dev/moq1/apps/whitelabel-web/brand.schema.json"}')).toHaveLength(1);
  });

  it("does not let a look-alike through", () => {
    expect(badUrls("http://localhost.evil.test/x")).toEqual(["http://localhost.evil.test/x"]);
    expect(badUrls("http://127.0.0.1.evil.test/x")).toEqual(["http://127.0.0.1.evil.test/x"]);
    expect(badUrls("https://www.w3.org/TR/some-spec/")).toHaveLength(1); // only the namespaces are identifiers
    expect(badUrls("https://json-schema.org/other")).toHaveLength(1);
    expect(badUrls("https://github.com/MOQ1-dev/moq1/other")).toHaveLength(1);
    expect(badUrls("http://user:pw@evil.test/x")).toEqual(["http://user:pw@evil.test/x"]);
    expect(badUrls("http://127.0.0.1@evil.test/x")).toEqual(["http://127.0.0.1@evil.test/x"]);
    expect(badUrls('fetch("https://[2001:db8::1]:8443/x")')).toEqual(["https://[2001:db8::1]:8443/x"]);
  });

  it("ignores patterns that only contain a scheme, and a scheme that is the end of another word", () => {
    expect(badUrls('const re = /^(https:\\/\\/[^\\s/?#@]+|http:\\/\\/(127\\.0\\.0\\.1|localhost))/; "https://"')).toEqual([]);
    expect(badUrls('"pattern": "^(https://[^\\\\s/?#@]+|http://(127\\\\.0\\\\.0\\\\.1|localhost)(:[0-9]{1,5})?)"')).toEqual([]);
    expect(badUrls("news://example.com/x")).toEqual([]);
  });

  it("drops trailing punctuation and reports each URL once", () => {
    expect(badUrls("see https://example.com/a. and https://example.com/a, again")).toEqual(["https://example.com/a"]);
  });

  it("reads the host of a URL", () => {
    expect(hostOf("https://Example.com:8443/a?b#c")).toBe("example.com");
    expect(hostOf("ws://[::1]:4242/x")).toBe("[::1]");
    expect(hostOf("https://[^")).toBeNull();
  });
});

describe("scanDir", () => {
  it("passes a folder with only local and identifier URLs", () => {
    const dir = build({
      "index.html": '<script src="assets/app.js"></script>',
      "assets/app.js": 'new WebSocket("ws://127.0.0.1:4242/ble")',
      "assets/app.css": "a { color: red }",
      "brand.json": '{"integrations":{"webhook":{"url":"http://127.0.0.1:8787/gym"}}}',
      "logo.svg": '<svg xmlns="http://www.w3.org/2000/svg"/>',
    });
    expect(scanDir(dir)).toEqual({ scanned: 5, violations: [] });
  });

  it("fails on an external URL in any text type, nested, and names the file", () => {
    const dir = build({
      "index.html": "<p>fine</p>",
      "assets/app.js": 'fetch("https://analytics.example.com/collect")',
      "assets/style.css": "@import url(https://fonts.example.com/css);",
      "deep/er/page.html": '<img src="http://tracker.example.com/pixel.gif">',
      "site.webmanifest": '{"start_url":"https://example.org/"}',
      "robots.txt": "Sitemap: https://example.net/sitemap.xml",
      "data.json": '{"u":"wss://live.example.com/x"}',
      "mark.svg": '<image href="https://img.example.com/a.png"/>',
    });
    const { scanned, violations } = scanDir(dir);
    expect(scanned).toBe(8);
    expect(violations.map((v) => v.file).sort()).toEqual(
      ["assets/app.js", "assets/style.css", "data.json", "deep/er/page.html", "mark.svg", "robots.txt", "site.webmanifest"].map((f) => f.split("/").join(path.sep)).sort(),
    );
  });

  it("does not read binary files", () => {
    const dir = build({ "index.html": "ok", "font.woff2": "https://example.com/in-a-binary" });
    expect(scanDir(dir)).toEqual({ scanned: 1, violations: [] });
  });
});
