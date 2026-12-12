// The tap game: closed on load (the demo path never sees it), opened with [G] or its button, a round of
// tapping to a beat whose taps travel as protocol bytes (the big button asks the twin for a touch, the
// twin sends `device_report` `button_event`, the app's client decodes it and only then does the game
// count it), the end screen, both devices, a phone viewport, four languages.
//
// `?gameSeconds=5` (read only by the game) shortens the round from 30 to 5 seconds so a whole round
// fits in a test; the countdown before it is still 3 seconds.

import { expect, test, type Page } from "@playwright/test";

const open = async (page: Page, query = "device=band-qc-01&gameSeconds=5") => {
  await page.goto(`/playground/?${query}`);
  await expect(page.getByTestId("device-select")).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { moq1Playground?: unknown }).moq1Playground));
};

const openGame = async (page: Page, query?: string) => {
  await open(page, query);
  await page.keyboard.press("g");
  await expect(page.getByTestId("game")).toBeVisible();
};

/** Start a round and wait until the countdown is over (the round is running). */
const startRound = async (page: Page) => {
  await page.getByTestId("game-start").click();
  await expect(page.getByTestId("game-countdown")).toBeVisible();
  await expect(page.getByTestId("game-countdown")).toBeHidden({ timeout: 6000 });
};

const score = async (page: Page) => Number(await page.getByTestId("game-score").textContent());

/** Tap now and then until a tap lands on a beat and the score moves (a beat every 600 ms, windows of
 *  about 200 ms each side, so a tap every 70 to 130 ms finds one quickly). */
const tapUntilScore = async (page: Page) => {
  const tap = page.getByTestId("game-tap");
  await expect
    .poll(
      async () => {
        await tap.click();
        return score(page);
      },
      { timeout: 10_000, intervals: [70, 110, 90, 130] },
    )
    .toBeGreaterThan(0);
};

const reportRows = (page: Page) => page.getByTestId("log-row").filter({ hasText: "device_report (button_event)" });

test("closed on load: no panel, no game chunk requested", async ({ page }) => {
  const chunks: string[] = [];
  page.on("request", (r) => {
    if (/\/game-[^/]*\.(js|css)$/.test(new URL(r.url()).pathname)) chunks.push(r.url());
  });
  await open(page);
  await expect(page.getByTestId("game-root")).toBeHidden();
  await expect(page.getByTestId("game-toggle")).toHaveAttribute("aria-pressed", "false");
  expect(chunks).toEqual([]);
});

test("[G] opens it, [G] closes it, the button and the close button do the same", async ({ page }) => {
  await open(page);
  await page.keyboard.press("g");
  await expect(page.getByTestId("game")).toBeVisible();
  await expect(page.getByTestId("game-toggle")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("g");
  await expect(page.getByTestId("game-root")).toBeHidden();
  await page.getByTestId("game-toggle").click();
  await expect(page.getByTestId("game")).toBeVisible();
  await page.getByTestId("game-close").click();
  await expect(page.getByTestId("game-root")).toBeHidden();
  await expect(page.getByTestId("game-toggle")).toBeFocused();
});

test("before a round: a start button, the clock at its full length, the path of a tap in one line", async ({ page }) => {
  await openGame(page);
  await expect(page.getByTestId("game-start")).toHaveText("start");
  await expect(page.getByTestId("game-time")).toHaveText("5");
  await expect(page.getByTestId("game-score")).toHaveText("0");
  await expect(page.getByTestId("game-result")).toBeHidden();
  await expect(page.getByTestId("game-source-note")).toContainText("each tap goes through the spec's bytes: device_report button_event");
});

test("a tap sends the spec's bytes to the app and comes back labelled simulated", async ({ page }) => {
  await openGame(page);
  const before = await reportRows(page).count();
  await expect(page.getByTestId("game-source-note")).toContainText("no tap yet");
  await page.getByTestId("game-tap").click();
  await expect(page.getByTestId("game-source-note")).toContainText("simulated");
  // the twin sent a device_report button_event packet (hex 73 2d ...), shown in the packet log
  await expect.poll(() => reportRows(page).count()).toBeGreaterThan(before);
  // outside a round nothing counts
  await expect(page.getByTestId("game-score")).toHaveText("0");
});

test("a touch from the twin's own API reaches the game the way the button's does", async ({ page }) => {
  await openGame(page);
  await startRound(page);
  await page.evaluate(() => {
    const host = (window as unknown as { moq1Playground: { host: { touch(g: string): void } } }).moq1Playground.host;
    // a touch from the twin's own API reaches the game the same way as the button
    host.touch("single");
  });
  await expect(page.getByTestId("game-source-note")).toContainText("simulated");
});

for (const device of ["band-qc-01", "ring-qc-01"]) {
  test(`a whole round on the ${device}: countdown, taps score, the end screen, play again`, async ({ page }) => {
    test.setTimeout(60_000);
    await openGame(page, `device=${device}&gameSeconds=5`);
    await page.getByTestId("game-start").click();
    await expect(page.getByTestId("game-countdown")).toContainText("3");
    await expect(page.getByTestId("game-start")).toBeHidden();
    await expect(page.getByTestId("game-countdown")).toBeHidden({ timeout: 6000 });
    await tapUntilScore(page);
    expect(await score(page)).toBeGreaterThan(0);
    await expect(page.getByTestId("game-verdict")).toHaveText(/perfect|good|miss/);
    // the round ends by itself
    await expect(page.getByTestId("game-result")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("game-time")).toHaveText("0");
    const result = page.getByTestId("game-result");
    await expect(result).toContainText("score:");
    await expect(result).toContainText("perfect");
    await expect(result).toContainText("good");
    await expect(result).toContainText("miss");
    await expect(result).toContainText("accuracy:");
    await expect(result).toContainText("best combo:");
    await expect(result).toContainText("best score this visit:");
    const final = await score(page);
    expect(final).toBeGreaterThan(0);
    // play again: a fresh round from zero
    await page.getByTestId("game-again").click();
    await expect(page.getByTestId("game-result")).toBeHidden();
    await expect(page.getByTestId("game-score")).toHaveText("0");
    await expect(page.getByTestId("game-countdown")).toBeVisible();
  });
}

test("the keyboard plays: Space on the focused tap button sends a tap", async ({ page }) => {
  await openGame(page);
  const before = await reportRows(page).count();
  await page.getByTestId("game-tap").focus();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("game-source-note")).toContainText("simulated");
  await expect.poll(() => reportRows(page).count()).toBeGreaterThan(before);
  await page.keyboard.press("Enter");
  await expect.poll(() => reportRows(page).count()).toBeGreaterThan(before + 1);
});

test("a device switch resets the round", async ({ page }) => {
  await openGame(page);
  await page.getByTestId("game-start").click();
  await expect(page.getByTestId("game-start")).toBeHidden();
  await page.getByTestId("device-select").selectOption("ring-qc-01");
  await expect(page.getByTestId("game-start")).toBeVisible();
  await expect(page.getByTestId("game-score")).toHaveText("0");
  await expect(page.getByTestId("game-countdown")).toBeHidden();
});

test("closing the panel in a round stops it, opening it again starts fresh", async ({ page }) => {
  await openGame(page);
  await page.getByTestId("game-start").click();
  await page.getByTestId("game-close").click();
  await expect(page.getByTestId("game-root")).toBeHidden();
  await page.keyboard.press("g");
  await expect(page.getByTestId("game-start")).toBeVisible();
});

for (const [lang, start, tap] of [
  ["en", "start", "tap the device"],
  ["pt", "começar", "toque no dispositivo"],
  ["es", "empezar", "toca el dispositivo"],
  ["fr", "commencer", "tape sur l’appareil"],
] as const) {
  test(`words in ${lang}`, async ({ page }) => {
    await openGame(page, `device=ring-qc-01&gameSeconds=5&lang=${lang}`);
    await expect(page.getByTestId("game-start")).toHaveText(start);
    await expect(page.getByTestId("game-tap")).toHaveText(tap);
    await expect(page.getByTestId("game-source-note")).toContainText("device_report button_event");
  });
}

test("the page's language switch reaches an open panel", async ({ page }) => {
  await openGame(page);
  await expect(page.getByTestId("game-start")).toHaveText("start");
  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("game-start")).toHaveText("começar");
});

test.describe("phone, 390 x 844", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("no sideways scroll, a tap target of at least 120 px, before and during a round", async ({ page }) => {
    test.setTimeout(60_000);
    await openGame(page);
    const noOverflow = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(await noOverflow()).toBe(true);
    const box = await page.getByTestId("game-tap").boundingBox();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(120);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(120);
    const panel = await page.getByTestId("game").boundingBox();
    expect(panel?.width ?? 999).toBeLessThanOrEqual(390);
    await startRound(page);
    expect(await noOverflow()).toBe(true);
    await tapUntilScore(page);
    await expect(page.getByTestId("game-result")).toBeVisible({ timeout: 15_000 });
    expect(await noOverflow()).toBe(true);
  });
});
