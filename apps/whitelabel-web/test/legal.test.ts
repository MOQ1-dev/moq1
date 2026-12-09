// The footer's legal line: wellness not medical, as-is, and links to the site's legal page (same
// origin: the built app names no outside origin), opened at the disclaimer or the privacy text in
// the UI language.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DICTIONARIES, LANGS } from "../src/i18n";
import { legalUrl } from "../src/legal";

const here = path.dirname(fileURLToPath(import.meta.url));

describe("footer legal line", () => {
  it("links /legal/ in the UI language, at the disclaimer or the privacy text", () => {
    for (const code of ["en", "pt", "es", "fr"]) {
      expect(legalUrl(code, "disclaimer")).toBe(`/legal/?lang=${code}#disclaimer-${code}`);
      expect(legalUrl(code, "privacy")).toBe(`/legal/?lang=${code}#privacy-${code}`);
    }
    expect(legalUrl("de", "privacy")).toBe("/legal/?lang=en#privacy-en");
  });

  it("the legal page has the anchors the footer links", () => {
    const page = readFileSync(path.join(here, "../../../site/legal/index.html"), "utf8");
    for (const code of ["en", "pt", "es", "fr"]) {
      expect(page).toContain(`id="disclaimer-${code}"`);
      expect(page).toContain(`id="privacy-${code}"`);
    }
  });

  it("has the three strings in every language", () => {
    expect(LANGS).toEqual(expect.arrayContaining(["en", "pt", "es", "fr"]));
    for (const code of LANGS) {
      const dict = DICTIONARIES[code];
      expect(dict["footer.legal"], code).toBeTruthy();
      expect(dict["footer.disclaimer"], code).toBeTruthy();
      expect(dict["footer.privacy"], code).toBeTruthy();
    }
    expect(DICTIONARIES.en["footer.legal"]).toBe("wellness, not medical · provided as-is");
  });

  it("is rendered by the footer as new-tab links", () => {
    const source = readFileSync(path.join(here, "../src/app.ts"), "utf8");
    expect(source).toContain('"data-testid": "footer-legal"');
    expect(source).toContain('target: "_blank"');
    expect(source).toContain('rel: "noopener noreferrer"');
  });
});
