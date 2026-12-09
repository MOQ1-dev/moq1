import { test as base, expect, type Page } from "@playwright/test";
import { THEMES, WIDGET_IDS } from "./ids.ts";

export interface Options {
  /** write the pixel baselines of this platform instead of skipping when there are none */
  writeBaselines: boolean;
}

export const test = base.extend<Options>({
  writeBaselines: [false, { option: true }],
});
export { expect };

export { THEMES, WIDGET_IDS, type Theme } from "./ids.ts";

/** Console errors and uncaught exceptions seen on the page so far. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (err) => errors.push(err.message));
  return errors;
}

/** Open the gallery and wait until every widget is drawn and the fonts are in. */
export async function openGallery(page: Page, lang?: string): Promise<void> {
  await page.goto(lang ? `/?lang=${lang}` : "/");
  await page.waitForFunction(
    (n) => document.querySelectorAll("figure[data-widget]").length === n,
    WIDGET_IDS.length * THEMES.length,
  );
  await page.evaluate(() => document.fonts.ready);
}

export function figure(page: Page, id: string, theme: string) {
  return page.locator(`figure[data-widget="${id}"][data-theme="${theme}"]`);
}
