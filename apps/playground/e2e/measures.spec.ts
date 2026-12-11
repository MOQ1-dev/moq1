// The measurements panel: closed on load (the demo path never sees it), opened with [M], one row per
// measure of the device, a switch that writes to the page's twin and reads back, the estimate
// disclaimer, the collapsed medical-grade section, the docs link, four languages.

import { expect, test } from "@playwright/test";

const open = async (page: import("@playwright/test").Page, query = "device=ring-qc-01") => {
  await page.goto(`/playground/?${query}`);
  await expect(page.getByTestId("device-select")).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { moq1Playground?: unknown }).moq1Playground));
};

test("closed on load: no panel, no measurements chunk requested", async ({ page }) => {
  const chunks: string[] = [];
  page.on("request", (r) => {
    if (/\/measures-[^/]*\.(js|css)$/.test(new URL(r.url()).pathname)) chunks.push(r.url());
  });
  await open(page);
  await expect(page.getByTestId("measures-root")).toBeHidden();
  await expect(page.getByTestId("measures-toggle")).toHaveAttribute("aria-pressed", "false");
  expect(chunks).toEqual([]);
});

test("[M] opens it, [M] closes it, the button and the close button do the same", async ({ page }) => {
  await open(page);
  await page.keyboard.press("m");
  await expect(page.getByTestId("measures")).toBeVisible();
  await expect(page.getByTestId("measures-toggle")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("m");
  await expect(page.getByTestId("measures-root")).toBeHidden();
  await page.getByTestId("measures-toggle").click();
  await expect(page.getByTestId("measures")).toBeVisible();
  await page.getByTestId("measures-close").click();
  await expect(page.getByTestId("measures-root")).toBeHidden();
  await expect(page.getByTestId("measures-toggle")).toBeFocused();
});

test("ring: turn stress off on the twin and it reads back off", async ({ page }) => {
  await open(page);
  await page.keyboard.press("m");
  const row = page.getByTestId("measure-stress");
  const sw = page.getByTestId("measure-stress-switch");
  await expect(row).toBeVisible();
  await expect(sw).toBeEnabled();
  await expect(sw).toBeChecked(); // the twin starts with every automatic measure on
  await sw.uncheck();
  await expect(page.getByTestId("measure-stress-status")).toContainText("read back: off");
  await expect(row).toHaveAttribute("data-state", "off");
  await expect(sw).not.toBeChecked();
  // what the twin holds, not only what the row says
  const held = await page.evaluate(() => {
    const host = (window as unknown as { moq1Playground: { host: { twin: { state: { stress_auto: boolean; spo2_auto: boolean } } } } }).moq1Playground.host;
    return { stress: host.twin.state.stress_auto, spo2: host.twin.state.spo2_auto };
  });
  expect(held).toEqual({ stress: false, spo2: true });
  // and a read after closing and opening the panel again says the same
  await page.keyboard.press("m");
  await page.keyboard.press("m");
  await expect(page.getByTestId("measure-stress-switch")).not.toBeChecked();
  await expect(page.getByTestId("measure-stress")).toHaveAttribute("data-state", "off");
  // turning it on again
  await page.getByTestId("measure-stress-switch").check();
  await expect(page.getByTestId("measure-stress-status")).toContainText("read back: on");
});

test("heart rate has an interval that is written and read back", async ({ page }) => {
  await open(page, "device=band-qc-01");
  await page.keyboard.press("m");
  const sel = page.getByTestId("measure-heart_rate-interval");
  await expect(sel).toBeEnabled();
  await sel.selectOption("30");
  await expect(page.getByTestId("measure-heart_rate-status")).toContainText("every 30 min");
  await expect(sel).toHaveValue("30");
});

test("rows: name, one line, chip, tag, battery cost, and a switch where the spec has bytes", async ({ page }) => {
  await open(page);
  await page.keyboard.press("m");
  for (const key of ["heart_rate", "spo2", "hrv", "stress"]) {
    const row = page.getByTestId(`measure-${key}`);
    await expect(row).toBeVisible();
    await expect(page.getByTestId(`measure-${key}-chip`)).toHaveText(/^(verified|unverified)$/);
    await expect(row).toContainText("battery use:");
    await expect(page.getByTestId(`measure-${key}-switch`)).toBeVisible();
  }
  await expect(page.getByTestId("measure-stress-tag-estimate")).toHaveText("estimate, not medical");
  await expect(page.getByTestId("measure-heart_rate-tag-estimate")).toHaveCount(0);
  // no settings bytes in the spec: the line says so, no switch
  await expect(page.getByTestId("measure-steps-missing")).toHaveText("documented by the maker, not yet in our spec");
  await expect(page.getByTestId("measure-steps-switch")).toHaveCount(0);
});

test("a measure the twin's support flag says it lacks is not drawn", async ({ page }) => {
  await open(page);
  await page.keyboard.press("m");
  await expect(page.getByTestId("measure-stress")).toBeVisible();
  await expect(page.getByTestId("measures-hidden")).toBeVisible();
  // the twin says it has no blood pressure support: that row is neither in the list nor in the medical section
  await expect(page.getByTestId("measure-blood_pressure")).toHaveCount(0);
});

test("the medical-grade section is collapsed, has no switch, and shows its tags", async ({ page }) => {
  await open(page);
  await page.keyboard.press("m");
  const section = page.getByTestId("measures-medical");
  await expect(section).toBeVisible();
  await expect(page.getByTestId("measures-medical-summary")).toHaveText("medical-grade estimates · off by default · builders switch them on");
  expect(await section.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(false);
  await page.getByTestId("measures-medical-summary").click();
  expect(await section.evaluate((el) => (el as HTMLDetailsElement).open)).toBe(true);
  const rows = section.locator("li.ms-row");
  expect(await rows.count()).toBeGreaterThan(0);
  await expect(section.locator("input")).toHaveCount(0);
  await expect(section.locator("[data-testid$='-tag-medical']").first()).toBeVisible();
});

test("the disclaimer shows with the estimate rows, verbatim", async ({ page }) => {
  await open(page);
  await page.keyboard.press("m");
  await expect(page.getByTestId("measures-disclaimer")).toHaveText(
    "these numbers are estimates from a consumer wearable's light sensor; they are not a medical device and must not be used to diagnose or treat anything; builders who show them are responsible for the claims they make in their market.",
  );
});

test("the docs link goes to the public measures page", async ({ page }) => {
  await open(page);
  await page.keyboard.press("m");
  await expect(page.getByTestId("measures-docs")).toContainText("every measure, per device: docs/measures.md");
  await expect(page.getByTestId("measures-docs-link")).toHaveAttribute("href", "https://github.com/MOQ1-dev/moq1/blob/main/docs/measures.md");
});

test("the keyboard reaches the switch", async ({ page }) => {
  await open(page);
  await page.keyboard.press("m");
  const sw = page.getByTestId("measure-hrv-switch");
  await expect(sw).toBeEnabled();
  await sw.focus();
  await page.keyboard.press("Space");
  await expect(page.getByTestId("measure-hrv-status")).toContainText("read back: off");
  await expect(sw).toBeFocused();
});

for (const [lang, disclaimerStart, tag, chip] of [
  ["pt", "estes números são estimativas", "estimativa, não médica", /^(verificado|não verificado)$/],
  ["es", "estas cifras son estimaciones", "estimación, no médica", /^(verificado|no verificado)$/],
  ["fr", "ces chiffres sont des estimations", "estimation, non médicale", /^(vérifié|non vérifié)$/],
] as const) {
  test(`words in ${lang}`, async ({ page }) => {
    await open(page, `device=ring-qc-01&lang=${lang}`);
    await page.keyboard.press("m");
    await expect(page.getByTestId("measures-disclaimer")).toContainText(disclaimerStart);
    await expect(page.getByTestId("measure-stress-tag-estimate")).toHaveText(tag);
    await expect(page.getByTestId("measure-stress-chip")).toHaveText(chip);
    await expect(page.getByTestId("measures-docs-link")).toHaveText("docs/measures.md");
  });
}

test("the page's language switch reaches an open panel", async ({ page }) => {
  await open(page);
  await page.keyboard.press("m");
  await expect(page.getByTestId("measures-disclaimer")).toContainText("these numbers are estimates");
  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("measures-disclaimer")).toContainText("estes números são estimativas");
});

test("a device switch redraws the list for the new device", async ({ page }) => {
  await open(page, "device=band-qc-01");
  await page.keyboard.press("m");
  await expect(page.getByTestId("measure-stress")).toBeVisible();
  await expect(page.getByTestId("measure-temperature")).toHaveCount(0); // the band has no temperature sensor
  await page.getByTestId("device-select").selectOption("ring-qc-01");
  await expect(page.getByTestId("measure-temperature")).toBeVisible();
  await expect(page.getByTestId("measure-stress-switch")).toBeEnabled();
});
