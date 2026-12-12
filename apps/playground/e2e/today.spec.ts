// The preview's "today" header (three score rings from the twin's logs, each with its tier pill and an
// "estimate, not medical" line) and the 7-day sparklines of the module cards. The numbers themselves
// are pinned against the python reference in test/studio-today.test.ts; here the page is checked:
// the header is there and first, the cards under it follow the arrows, four languages, three themes,
// three frames. Which score is possible depends on the time of day the test runs (last night is
// logged from 08:00), so a score is either a number or "not possible" with a reason, never a blank.

import { expect, test, type Page } from "@playwright/test";

async function ready(page: Page, url = "/playground/?view=2d&lang=en"): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId("view")).toHaveAttribute("data-view", /^(2d|3d)$/);
  await expect.poll(() => page.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
  await expect(page.getByTestId("st-score-recovery")).toBeVisible();
}

const SCORES = ["recovery", "effort", "rest"] as const;
const shown = (page: Page) =>
  page.locator('[data-testid="st-modules"] > [data-module]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.module ?? ""));

/** The header's three rings: a number 0-100 or a dash with a reason, and a pill with words. */
async function expectRings(page: Page, tiers: RegExp, pills: RegExp): Promise<void> {
  for (const name of SCORES) {
    const score = page.getByTestId(`st-score-${name}`);
    await expect(score.locator(".moq-w-ring svg")).toHaveCount(1);
    const value = (await score.locator(".st-score-value").textContent()) ?? "";
    expect(value).toMatch(/^(\d{1,3}|—)$/);
    if (/^\d/.test(value)) expect(Number(value)).toBeLessThanOrEqual(100);
    await expect(page.getByTestId(`st-tier-${name}`)).toHaveText(value === "—" ? pills : tiers);
    // a ring that is not possible says why, in words
    await expect(score.locator(".st-score-reason")).toHaveCount(value === "—" ? 1 : 0);
  }
}

test.describe("the today header", () => {
  test("three rings with tier pills and the estimate line, first in the app", async ({ page }) => {
    await ready(page);
    await expectRings(page, /^(calibrating|building|solid)$/, /^not possible from this data$/);
    await expect(page.getByTestId("st-scores-note")).toContainText("estimate, not medical");
    await expect(page.getByTestId("st-scores-note")).toContainText("simulated");
    await expect(page.getByTestId("st-scores").locator("h3")).toHaveText("today");
    // above the cards, below the app bar and the date line
    const head = (await page.getByTestId("st-scores").boundingBox()) as { y: number; height: number };
    const first = (await page.locator('[data-testid="st-modules"] > [data-module]').first().boundingBox()) as { y: number };
    const date = (await page.getByTestId("st-today").boundingBox()) as { y: number };
    expect(head.y).toBeGreaterThan(date.y);
    expect(head.y + head.height).toBeLessThanOrEqual(first.y);
    // the header is not a studio module: the module list has no new row
    await expect(page.locator('[data-testid="st-panel-features"] li[data-module="today"]')).toHaveCount(0);
  });

  test("moving a module with the arrows reorders the cards under the header; the header stays first", async ({ page }) => {
    await ready(page);
    expect(await shown(page)).toEqual(["hr", "steps", "sleep", "goals", "alerts"]);
    await page.getByTestId("st-down-hr").click();
    expect(await shown(page)).toEqual(["steps", "hr", "sleep", "goals", "alerts"]);
    await page.getByTestId("st-up-alerts").click();
    expect(await shown(page)).toEqual(["steps", "hr", "sleep", "alerts", "goals"]);
    // in the DOM the header comes right before the cards' container
    const order = await page.getByTestId("st-app").evaluate((app) =>
      Array.from(app.children, (c) => (c as HTMLElement).dataset.testid ?? c.tagName.toLowerCase()),
    );
    const at = (id: string) => order.indexOf(id);
    expect(at("st-scores")).toBeGreaterThan(-1);
    expect(at("st-scores")).toBeLessThan(at("st-modules"));
    expect(at("st-today")).toBeLessThan(at("st-scores"));
    // and the three rings are still there, unchanged by the move
    await expectRings(page, /^(calibrating|building|solid)$/, /^not possible from this data$/);
  });

  test("with every module off the header is still there", async ({ page }) => {
    await ready(page, "/playground/?view=2d&lang=en#studio&m=");
    await expect(page.getByTestId("st-empty")).toBeVisible();
    await expect(page.getByTestId("st-scores")).toBeVisible();
    await expect(page.getByTestId("st-scores").locator(".st-score")).toHaveCount(3);
  });

  for (const [lang, heading, estimate, tiers, pills] of [
    ["pt", "hoje", "estimativa, não é medida médica", /^(calibrando|em formação|sólido)$/, /^não é possível com estes dados$/],
    ["es", "hoy", "estimación, no es una medida médica", /^(calibrando|en construcción|sólido)$/, /^no es posible con estos datos$/],
    ["fr", "aujourd'hui", "estimation, pas une mesure médicale", /^(calibrage|en construction|solide)$/, /^impossible avec ces données$/],
  ] as const) {
    test(`the header speaks ${lang}`, async ({ page }) => {
      await ready(page, `/playground/?view=2d&lang=${lang}`);
      await expect(page.getByTestId("st-scores").locator("h3")).toHaveText(heading);
      await expect(page.getByTestId("st-scores-note")).toContainText(estimate);
      await expectRings(page, tiers, pills);
    });
  }

  for (const theme of ["clear", "night", "friendly"] as const) {
    test(`the rings and pills are readable in the ${theme} theme`, async ({ page }) => {
      await ready(page);
      await page.getByTestId("st-tab-style").click();
      await page.getByTestId(`st-theme-${theme}`).check();
      await expect(page.getByTestId("st-app")).toHaveAttribute("data-theme", theme);
      for (const name of SCORES) {
        const score = page.getByTestId(`st-score-${name}`);
        await expect(score).toBeVisible();
        // the card and the pill do not blend into the page: text and background differ
        const [ink, bg] = await score.evaluate((el) => {
          const cs = getComputedStyle(el);
          return [cs.color, cs.backgroundColor];
        });
        expect(ink).not.toBe(bg);
        const pill = await page.getByTestId(`st-tier-${name}`).evaluate((el) => {
          const cs = getComputedStyle(el);
          return [cs.color, cs.backgroundColor];
        });
        expect(pill[0]).not.toBe(pill[1]);
      }
    });
  }

  for (const platform of ["web", "android", "ios"] as const) {
    test(`the header fits the ${platform} frame, no sideways scroll`, async ({ page }) => {
      await ready(page);
      await page.getByTestId(`st-platform-${platform}`).check();
      await expect(page.getByTestId("st-frame")).toHaveAttribute("data-platform", platform);
      const over = await page.getByTestId("st-app").evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(over).toBeLessThanOrEqual(1);
      const app = (await page.getByTestId("st-app").boundingBox()) as { x: number; width: number };
      for (const name of SCORES) {
        const box = (await page.getByTestId(`st-score-${name}`).boundingBox()) as { x: number; width: number };
        expect(box.x).toBeGreaterThanOrEqual(app.x - 1);
        expect(box.x + box.width).toBeLessThanOrEqual(app.x + app.width + 1);
      }
    });
  }

  test("replay the week: the day shows, the scores change at least once, then it returns to today", async ({ page }) => {
    test.setTimeout(60_000);
    await ready(page);
    const button = page.getByTestId("st-replay");
    const day = page.getByTestId("st-replay-day");
    await expect(button).toHaveText("replay the week");
    await expect(day).toHaveText("");
    const ringText = () => page.getByTestId("st-scores").locator(".st-score-value, .st-tier").allTextContents();
    const today = (await ringText()).join("|");
    await button.click();
    await expect(day).toContainText("day 1 of");
    await expect(button).toHaveText("stop");
    const seen = new Set<string>();
    for (let i = 0; i < 40 && (await day.textContent()); i++) {
      seen.add((await ringText()).join("|"));
      await page.waitForTimeout(400);
    }
    expect(seen.size).toBeGreaterThan(1);
    // back to today
    await expect(day).toHaveText("");
    await expect(button).toHaveText("replay the week");
    expect((await ringText()).join("|")).toBe(today);
    await expect(page.getByTestId("st-scores-note")).toContainText("estimate, not medical");
  });

  test("replay can be stopped", async ({ page }) => {
    await ready(page);
    await page.getByTestId("st-replay").click();
    await expect(page.getByTestId("st-replay-day")).toContainText("day 1 of");
    await page.getByTestId("st-replay").click();
    await expect(page.getByTestId("st-replay-day")).toHaveText("");
    await expect(page.getByTestId("st-replay")).toHaveText("replay the week");
    await expect(page.getByTestId("st-scores").locator(".st-score")).toHaveCount(3);
  });

  test("the header reads the twin: a night with no sleep logged makes rest not possible", async ({ page }) => {
    await ready(page);
    await page.evaluate(() => {
      const w = window as unknown as { moq1Playground: { host: { twin: { state: { sleep_log: unknown[] } } } } };
      w.moq1Playground.host.twin.state.sleep_log.length = 0;
    });
    // the next state event redraws it: a slider move on the device side is one
    await page.getByTestId("slider-heart_rate").fill("77");
    await expect(page.getByTestId("st-score-rest").locator(".st-score-value")).toHaveText("—");
    await expect(page.getByTestId("st-score-rest").locator(".st-score-reason")).toHaveText("no sleep logged for last night");
    await expect(page.getByTestId("st-tier-rest")).toHaveText("not possible from this data");
  });
});

test.describe("the 7-day sparklines", () => {
  test("steps, goals, heart rate and sleep cards each carry one, with a caption", async ({ page }) => {
    await ready(page, "/playground/?view=2d&lang=en#studio&m=hr.steps.sleep.goals.alerts");
    const caption = {
      steps: "steps, last 7 days",
      goals: "steps, last 7 days",
      hr: "resting heart rate (estimate), last 7 days",
      sleep: "sleep in minutes, last 7 days",
    };
    for (const [id, text] of Object.entries(caption)) {
      const card = page.locator(`[data-testid="st-modules"] > [data-module="${id}"]`);
      await expect(card.locator('[data-testid="st-spark"]')).toHaveCount(1);
      await expect(card.locator(".st-spark-caption")).toHaveText(text);
      await expect(card.locator("svg.st-spark-art polyline.st-spark-line").first()).toBeVisible();
    }
    // cards with no daily series have none
    await expect(page.locator('[data-testid="st-modules"] > [data-module="alerts"] [data-testid="st-spark"]')).toHaveCount(0);
    // the seeded week has a value on each of the 7 days for steps
    await expect(page.locator('[data-module="steps"] [data-testid="st-spark"]')).toHaveAttribute("data-points", "7");
  });

  test("the live heart-rate card keeps its sparkline while the readings change, and stays simulated", async ({ page }) => {
    await ready(page, "/playground/?view=2d&lang=en#studio&m=hr");
    const card = page.locator('[data-testid="st-modules"] > [data-module="hr"]');
    await page.getByTestId("slider-heart_rate").fill("101");
    await expect(card.locator(".moq-w-big").first()).toHaveText("101");
    await expect(card.locator('[data-testid="st-spark"]')).toHaveCount(1);
    await expect(page.getByTestId("st-badge")).toHaveText("preview");
    await expect(page.getByTestId("st-note")).toContainText("simulated");
  });

  test("the captions follow the page language", async ({ page }) => {
    await ready(page, "/playground/?view=2d&lang=pt#studio&m=steps");
    await expect(page.locator('[data-module="steps"] .st-spark-caption')).toHaveText("passos, últimos 7 dias");
  });
});
