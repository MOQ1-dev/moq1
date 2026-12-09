// The privacy policy template (markdown) and the page the app links by default (html) stay in step.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const md = readFileSync(path.join(APP, "PRIVACY_POLICY_TEMPLATE.md"), "utf8");
const html = readFileSync(path.join(APP, "public", "privacy-policy.html"), "utf8");

const PLACEHOLDER = /\{\{[A-Z][A-Z_]*\}\}/g;

describe("privacy policy template", () => {
  it("has placeholders", () => {
    expect(new Set(md.match(PLACEHOLDER)).size).toBeGreaterThan(5);
  });

  it("shows every markdown placeholder in the html page", () => {
    const missing = [...new Set(md.match(PLACEHOLDER) ?? [])].filter((p) => !html.includes(p));
    expect(missing).toEqual([]);
  });

  it("uses no placeholder in the html that the markdown lacks", () => {
    const inMd = new Set(md.match(PLACEHOLDER) ?? []);
    const extra = [...new Set(html.match(PLACEHOLDER) ?? [])].filter((p) => !inMd.has(p));
    expect(extra).toEqual([]);
  });

  it("the html page is self-contained: no external urls, no scripts", () => {
    expect(html).not.toMatch(/https?:\/\//);
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/<link\b/i);
    expect(html).not.toMatch(/<img\b/i);
  });

  it("says it is a template and not legal advice", () => {
    expect(html).toMatch(/this is a template/i);
    expect(md.split("\n")[0]).toMatch(/not legal advice/i);
  });
});
