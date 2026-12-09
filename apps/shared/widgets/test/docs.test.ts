import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { WIDGETS } from "../src/index.ts";
import { WIDGET_IDS } from "../e2e/ids.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const docsDir = path.resolve(here, "../../../../docs/design");
const page = readFileSync(path.join(docsDir, "README.md"), "utf8");

describe("docs/design", () => {
  it("keeps the e2e id list in step with the package", () => {
    expect([...WIDGET_IDS]).toEqual(WIDGETS.map((w) => w.id));
  });

  for (const def of WIDGETS) {
    it(`${def.id} is in the page, with a row, both screenshots and its needs`, () => {
      const row = page.split("\n").find((line) => line.startsWith(`| \`${def.id}\` |`));
      expect(row, `row for ${def.id}`).toBeDefined();
      for (const theme of ["clear", "night"]) {
        const file = `widgets/${def.id}-${theme}.png`;
        expect(row).toContain(`(${file})`);
        expect(existsSync(path.join(docsDir, file)), file).toBe(true);
      }
      for (const need of def.needs) expect(row).toContain(`\`${need}\``);
      expect(row).toContain(def.audience);
    });
  }

  it("links the token table and the token readme", () => {
    expect(page).toContain("tokens.md");
    expect(page).toContain("design/README.md");
  });
});
