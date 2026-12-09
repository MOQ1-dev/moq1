// The hosted copy on moq1.dev shows the site's favicon set; every other build (a fork's included)
// keeps the brand's own icon, because the MOQ1 mark is not under the open licences.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { siteFavicons } from "../vite.config.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const indexHtml = fs.readFileSync(path.join(here, "..", "index.html"), "utf8");
const SITE_LINKS = ["/favicon.ico", "/favicon.svg", "/apple-touch-icon.png", "/site.webmanifest"];

function transform(mode: string): string {
  const hook = siteFavicons(mode).transformIndexHtml as {
    order: string;
    handler: (html: string) => string;
  };
  expect(hook.order).toBe("post");
  return hook.handler(indexHtml);
}

describe("favicons per build mode", () => {
  it("site mode swaps the brand icon for the site's favicon set", () => {
    const html = transform("site");
    for (const href of SITE_LINKS) expect(html).toContain(`href="${href}"`);
    expect(html).not.toContain('href="logo.svg"');
  });

  it.each(["production", "development", "test"])("%s keeps the brand's own icon", (mode) => {
    const html = transform(mode);
    expect(html).toBe(indexHtml);
    expect(html).toContain('<link rel="icon" href="logo.svg" />');
    for (const href of SITE_LINKS) expect(html).not.toContain(href);
  });
});
