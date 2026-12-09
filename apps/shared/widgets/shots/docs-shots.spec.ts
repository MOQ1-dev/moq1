import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { figure, openGallery, test, WIDGET_IDS } from "../e2e/fixtures.ts";

const here = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(here, "../../../../docs/design/widgets");

test.beforeAll(() => {
  mkdirSync(outDir, { recursive: true });
});

for (const id of WIDGET_IDS) {
  for (const theme of ["clear", "night"] as const) {
    test(`docs screenshot: ${id} ${theme}`, async ({ page }) => {
      await openGallery(page);
      await figure(page, id, theme).screenshot({ path: path.join(outDir, `${id}-${theme}.png`) });
    });
  }
}
