// The page layout at the five sizes it is designed for: desktop 1440x900 and 1280x720 (three
// columns, no page scroll, the key controls in view), tablet 1024x768 and 768x1024 and phone 390x844
// (no sideways scroll, touch targets of at least 44px). The screenshots of the same sizes are made by
// shots/layout.spec.ts.
import { expect, test, type Page } from "@playwright/test";

const DESKTOP = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1280x720", width: 1280, height: 720 },
] as const;
const SMALLER = [
  { name: "1024x768", width: 1024, height: 768 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 },
] as const;

// what a visitor needs on the first screen: the device, its values, faults, a recording to play, the
// packet log, and the app config with its preview, platform and country
const KEY = [
  "view",
  "slider-heart_rate",
  "toggle-worn",
  "fault-not_worn",
  "rec-select",
  "rec-play",
  "log-clear",
  "st-change-template",
  "st-start",
  "st-app",
  "st-platform-ios",
  "st-country",
  "legal-link",
];

async function ready(page: Page, width: number, height: number, lang = "en") {
  await page.setViewportSize({ width, height });
  await page.goto(`/playground/?view=2d&lang=${lang}`);
  await expect(page.getByTestId("view")).toHaveAttribute("data-view", "2d");
  await expect(page.getByTestId("studio")).toBeAttached();
  await expect(page.locator('[data-testid="st-modules"] .moq-w-big').first()).toHaveText(/\d/, { timeout: 15_000 });
}

async function sideways(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

test.describe("layout: desktop", () => {
  // english, and french for the longest strings
  for (const [size, lang] of DESKTOP.flatMap((s) => [[s, "en"], [s, "fr"]] as const)) {
    test(`${size.name} ${lang}: no page scroll, and the key controls are in view and on top`, async ({ page }) => {
      await ready(page, size.width, size.height, lang);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      const down = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      expect(down).toBeLessThanOrEqual(1);
      for (const id of KEY) {
        const where = await page.getByTestId(id).evaluate((el) => {
          // a checkbox or radio is drawn inside its label: measure the label
          const box = (el.closest("label") ?? el).getBoundingClientRect();
          const x = box.left + Math.min(box.width / 2, 12);
          const y = box.top + Math.min(box.height / 2, 12);
          const inView = box.width > 0 && box.height > 0 && box.left >= 0 && box.top >= 0 && box.right <= window.innerWidth + 0.5 && box.bottom <= window.innerHeight + 0.5;
          const top = document.elementFromPoint(x, y);
          const onTop = !!top && (top === el || el.contains(top) || top.contains(el) || (el.closest("label")?.contains(top) ?? false));
          return { inView, onTop };
        });
        expect(where, id).toEqual({ inView: true, onTop: true });
      }
    });
  }

  test("1280x720 with real band mode on: the device pane scrolls as one box, no scroll box inside it", async ({ page }) => {
    await ready(page, 1280, 720);
    test.skip(!(await page.getByTestId("real-toggle").isVisible()), "this browser has no web bluetooth");
    await page.getByTestId("real-toggle").click();
    await expect(page.getByTestId("real-band")).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    const inner = await page.getByTestId("pane-device").evaluate((pane) =>
      Array.from(pane.querySelectorAll<HTMLElement>("*"))
        .filter((el) => el !== pane && !el.closest(".dp-logwrap, [data-testid=log-body]"))
        .filter((el) => /(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 1)
        .map((el) => el.className || el.tagName),
    );
    expect(inner).toEqual([]);
  });
});

test.describe("layout: tablet and phone", () => {
  for (const size of SMALLER) {
    test(`${size.name}: no sideways scroll, and every touch target is at least 44px`, async ({ page }) => {
      await ready(page, size.width, size.height);
      const tabs = await page.getByTestId("tab-app").isVisible();
      for (const tab of tabs ? ["tab-device", "tab-app"] : [null]) {
        if (tab) await page.getByTestId(tab).click();
        expect(await sideways(page), `${tab ?? "page"} scrolls sideways`).toBeLessThanOrEqual(0);
        const small = await page.evaluate(() => {
          const out: string[] = [];
          const sel = 'button, select, a[href], input:not([type="hidden"])';
          for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
            // the preview draws the builder's own app, at its own sizes: not the page's controls
            if (el.closest(".st-app")) continue;
            const box = el.getBoundingClientRect();
            if (box.width === 0 || box.height === 0) continue;
            const style = getComputedStyle(el);
            if (style.visibility === "hidden") continue;
            const kind = (el as HTMLInputElement).type;
            // a checkbox or radio is tapped through its label (around it, or pointing at it with for=)
            const label = (el as HTMLInputElement).labels?.[0] ?? el.closest("label");
            const target = (kind === "checkbox" || kind === "radio") && label ? label : el;
            const t = target.getBoundingClientRect();
            if (t.height < 43.5 || t.width < 43.5) out.push(`${el.dataset.testid ?? el.tagName.toLowerCase()} ${Math.round(t.width)}x${Math.round(t.height)}`);
          }
          return out;
        });
        expect(small, `${tab ?? "page"}: targets under 44px`).toEqual([]);
      }
    });
  }
});
