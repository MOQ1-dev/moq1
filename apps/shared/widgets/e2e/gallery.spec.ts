import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  THEMES,
  WIDGET_IDS,
  expect,
  figure,
  openGallery,
  test,
  watchErrors,
} from "./fixtures.ts";

const here = path.dirname(fileURLToPath(import.meta.url));

for (const id of WIDGET_IDS) {
  for (const theme of THEMES) {
    test.describe(`${id} in ${theme}`, () => {
      test("renders, fits its box and logs no errors", async ({ page }) => {
        const errors = watchErrors(page);
        await openGallery(page);
        const fig = figure(page, id, theme);
        await expect(fig).toHaveCount(1);

        const box = await fig.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.width).toBeGreaterThan(0);
        expect(box!.height).toBeGreaterThan(0);
        expect(Math.round(box!.width)).toBe(320);

        const widget = fig.locator(`.moq-w[data-widget="${id}"]`);
        await expect(widget).toHaveCount(1);
        await expect(widget).toHaveAttribute("aria-label", /\S/);

        // nothing sticks out of the figure on the left or right, and nothing scrolls sideways
        const overflow = await fig.evaluate((el) => {
          const outer = el.getBoundingClientRect();
          const bad: string[] = [];
          for (const node of el.querySelectorAll("*")) {
            const r = node.getBoundingClientRect();
            if (r.width === 0 && r.height === 0) continue;
            if (r.left < outer.left - 1 || r.right > outer.right + 1) {
              bad.push(`${node.tagName.toLowerCase()}.${node.getAttribute("class") ?? ""}`);
            }
            // (the screen-reader-only text is clipped on purpose)
            if (
              node.scrollWidth > node.clientWidth + 1 &&
              getComputedStyle(node).display !== "inline" &&
              !node.classList.contains("moq-w-sr")
            ) {
              bad.push(`scrolls: ${node.tagName.toLowerCase()}.${node.getAttribute("class") ?? ""}`);
            }
          }
          return bad;
        });
        expect(overflow).toEqual([]);
        expect(errors).toEqual([]);
      });

      test("matches the pixel baseline of this platform", async ({ page, writeBaselines }, testInfo) => {
        const name = `${id}-${theme}.png`;
        // CI runs on linux and has no baselines: the structural checks above still run there
        test.skip(
          !writeBaselines && !existsSync(testInfo.snapshotPath(name)),
          `no pixel baseline for ${process.platform}`,
        );
        await openGallery(page);
        await expect(figure(page, id, theme)).toHaveScreenshot(name, { maxDiffPixelRatio: 0.02 });
      });
    });
  }

  test(`${id} looks different in clear and night`, async ({ page }) => {
    await openGallery(page);
    const clear = await figure(page, id, "clear").screenshot();
    const night = await figure(page, id, "night").screenshot();
    expect(clear.equals(night)).toBe(false);
  });
}

for (const lang of ["pt-BR", "es", "fr"] as const) {
  test(`every widget renders in ${lang}`, async ({ page }) => {
    const errors = watchErrors(page);
    await openGallery(page, lang);
    const table: Record<string, string> = JSON.parse(
      readFileSync(path.join(here, `../strings/${lang}.json`), "utf8"),
    );
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    const text = await page.locator("#gallery").innerText();
    expect(text).not.toContain("[missing:");
    for (const id of WIDGET_IDS) {
      for (const theme of THEMES) {
        const title = figure(page, id, theme).locator(".moq-w-title");
        await expect(title).toHaveText(table[`${id}.title`]!);
      }
    }
    expect(errors).toEqual([]);
  });
}

test("the ring and the goal bar are progressbars", async ({ page }) => {
  await openGallery(page);
  for (const id of ["steps-ring", "goal-progress"]) {
    const bar = figure(page, id, "clear").locator('[role="progressbar"]');
    await expect(bar).toHaveAttribute("aria-valuenow", /^\d+$/);
    await expect(bar).toHaveAttribute("aria-valuemax", /^\d+$/);
  }
});

test("the unit test list of widgets and the gallery agree", async ({ page }) => {
  await openGallery(page);
  const ids = await page
    .locator('figure[data-theme="clear"]')
    .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.widget));
  expect(ids).toEqual([...WIDGET_IDS]);
});
