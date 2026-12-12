// The Today screen against the real twin: it is the first tab, shows the three score rings (with a
// number and a tier, or "not possible"), the live heart rate, the cards with a sparkline, lets the
// person reorder the cards and change the goals (both kept after a reload), speaks the four
// languages and shows the first-run card once.

import { expect, test, type Page } from "@playwright/test";
import { resetTwin } from "./twin";

test.beforeEach(async () => {
  await resetTwin();
});

/** The twin reads the last days one command at a time: wait until the screen says it is done. */
async function settled(page: Page): Promise<void> {
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("today-reread")).toBeVisible({ timeout: 30_000 });
}

const cardIds = (page: Page) => page.locator('[data-testid="today-cards"] > li').evaluateAll((els) => els.map((el) => el.getAttribute("data-card")));

test("today is the first tab and the screen the app opens on", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  const tabs = page.getByTestId("tabs").locator("button");
  await expect(tabs.first()).toHaveAttribute("data-testid", "tab-today");
  await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
  await expect(page.getByTestId("module-today")).toBeVisible();
});

test("three rings, each with a number and a tier or the words 'not possible'", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  for (const key of ["recovery", "effort", "rest"]) {
    const cell = page.locator(`[data-testid="today-rings"] [data-score="${key}"]`);
    await expect(cell).toBeVisible();
    const state = await cell.getAttribute("data-state");
    if (state === "value") {
      await expect(cell.locator(".moq-w-score-value")).toHaveText(/^\d{1,3}$/);
      await expect(cell.locator(".moq-w-tier")).toHaveText(/calibrating|building|solid/);
    } else {
      await expect(cell.locator(".moq-w-tier")).toHaveText("not possible");
    }
  }
  // what they are: an estimate, not medical
  await expect(page.getByTestId("today-rings")).toContainText("estimate, not medical");
});

test("the live heart rate shows on the same screen", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("live-hr")).toBeVisible();
  await expect(page.getByTestId("live-hr")).toHaveText(/^\d{2,3}$/, { timeout: 30_000 });
  await expect(page.getByTestId("today-live").getByTestId("module-live")).toBeVisible();
});

test("the cards come with a sparkline and what to trust about them", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  // the band has no temperature log: no temperature card
  expect(await cardIds(page)).toEqual(["activity", "sleep", "heart", "workouts", "spo2"]);
  for (const id of ["activity", "sleep", "heart", "spo2"]) {
    const card = page.getByTestId(`today-card-${id}`);
    await expect(card).toBeVisible();
    await expect(card.locator("svg.moq-w-spark")).toBeVisible();
    // the sleep log is verified on a real band; the others are still to be checked there
    await expect(card.locator(id === "sleep" ? ".moq-w-tag-verified" : ".moq-w-tag-unverified")).toBeVisible();
    await expect(card.locator(".moq-w-tag-simulated")).toBeVisible();
  }
  await expect(page.getByTestId("today-card-spo2").locator(".moq-w-tag-estimate")).toHaveText("estimate, not medical");
  // activity: today's steps against the goal
  await expect(page.getByTestId("today-card-activity").locator(".moq-w-goal-text")).toContainText("/ 8,000");
  await expect(page.getByTestId("today-distance")).toContainText("/ 5 km");
});

test("reordering the cards is kept after a reload", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await page.getByTestId("today-edit").click();
  await expect(page.getByTestId("today-up-activity")).toBeDisabled();
  await page.getByTestId("today-down-activity").click();
  expect(await cardIds(page)).toEqual(["sleep", "activity", "heart", "workouts", "spo2"]);
  // keyboard: the moved card's button keeps the focus
  await expect(page.getByTestId("today-down-activity")).toBeFocused();
  await page.reload();
  await settled(page);
  expect(await cardIds(page)).toEqual(["sleep", "activity", "heart", "workouts", "spo2"]);
});

test("a goal changed in settings changes the activity card and survives a reload", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await page.getByTestId("settings-summary").click();
  const steps = page.getByTestId("settings-goal-steps");
  await expect(steps).toHaveValue("8000");
  await steps.fill("4000");
  await steps.press("Tab");
  await expect(page.getByTestId("today-card-activity").locator(".moq-w-goal-text")).toContainText("/ 4,000");
  // out of bounds: refused, with the reason, and nothing changes
  await steps.fill("5");
  await steps.press("Tab");
  await expect(page.getByTestId("settings-error-steps")).toContainText("1,000");
  await expect(page.getByTestId("settings-goal-steps")).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("today-card-activity").locator(".moq-w-goal-text")).toContainText("/ 4,000");
  await page.reload();
  await settled(page);
  await expect(page.getByTestId("today-card-activity").locator(".moq-w-goal-text")).toContainText("/ 4,000");
  await page.getByTestId("settings-summary").click();
  await page.getByTestId("settings-goals-reset").click();
  await expect(page.getByTestId("today-card-activity").locator(".moq-w-goal-text")).toContainText("/ 8,000");
});

test("the first-run card is shown once and stays closed after a reload", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("today-onboarding")).toBeVisible();
  await expect(page.getByTestId("today-onboarding")).toContainText("30 seconds");
  await page.getByTestId("today-onboarding-measures").click();
  await expect(page.getByTestId("today-measures")).toHaveAttribute("open", "");
  await page.getByTestId("today-onboarding-dismiss").click();
  await expect(page.getByTestId("today-onboarding")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("module-today")).toBeVisible();
  await expect(page.getByTestId("today-onboarding")).toHaveCount(0);
  // it can be brought back from the settings
  await page.getByTestId("settings-summary").click();
  await page.getByTestId("settings-onboarding-show").click();
  await expect(page.getByTestId("today-onboarding")).toBeVisible();
});

test("what this device measures: groups from the spec, no medical measure", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await page.getByTestId("today-measures-summary").click();
  await expect(page.getByTestId("today-measures-verified")).toBeVisible();
  await expect(page.getByTestId("today-measures-unverified")).toContainText("SpO2");
  await expect(page.getByTestId("today-measures-absent")).toBeVisible();
  for (const key of ["blood_pressure", "blood_sugar", "lipids", "ecg", "menstruation"]) {
    await expect(page.getByTestId(`today-measure-${key}`)).toHaveCount(0);
    await expect(page.getByTestId(`today-absent-${key}`)).toHaveCount(0);
  }
});

for (const [code, tab, card, rings] of [
  ["pt", "hoje", "atividade", "recuperação"],
  ["es", "hoy", "actividad", "recuperación"],
  ["fr", "aujourd’hui", "activité", "récupération"],
] as const) {
  test(`today speaks ${code}`, async ({ page }) => {
    await page.goto(`/?lang=${code}`);
    await settled(page);
    await expect(page.getByTestId("tab-today")).toHaveText(tab);
    await expect(page.getByTestId("today-card-activity")).toContainText(card);
    await expect(page.getByTestId("today-rings")).toContainText(rings);
    // no english word is left on the cards
    await expect(page.getByTestId("today-card-sleep")).not.toContainText("not read");
  });
}

test("changing the language redraws today without reading again", async ({ page }) => {
  await page.goto("/");
  await settled(page);
  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("tab-today")).not.toHaveText("today");
  await expect(page.getByTestId("today-reread")).toBeVisible();
});
