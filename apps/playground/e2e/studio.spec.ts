// The studio ("build your app") on the app side of the Playground: it opens from its tab, its key and
// a #studio link; every switch updates the preview at once; the footer frames and country picker work;
// the whole state survives a round trip through the URL. Today's view stays the default and keeps
// working (demo-path.spec.ts and wiring.spec.ts are not touched by this file).

import { expect, test, type Page } from "@playwright/test";

// the module ids come from the switches on the page (state.ts now pulls in the bundler's glob import,
// which the test runner cannot load)
async function moduleIds(page: Page): Promise<string[]> {
  const ids = await page
    .locator('[data-testid="st-panel-features"] li[data-module]')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.module ?? ""));
  expect(ids.length).toBeGreaterThanOrEqual(22);
  return ids;
}

async function ready(page: Page, url = "/playground/?view=2d&lang=en"): Promise<void> {
  await page.goto(url);
  await expect(page.getByTestId("view")).toHaveAttribute("data-view", /^(2d|3d)$/);
  await expect.poll(() => page.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
}

async function openStudio(page: Page): Promise<void> {
  await page.getByTestId("view-studio").click();
  await expect(page.getByTestId("studio")).toBeVisible();
}

const mod = (page: Page, id: string) => page.locator(`[data-testid="st-modules"] > [data-module="${id}"]`);

test.describe("the studio", () => {
  test("today's view is the default; the tab and [S] open the studio, the app tab brings the app back", async ({ page }) => {
    await ready(page);
    await expect(page.getByTestId("view-app")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("app-frame")).toBeVisible();
    await expect(page.getByTestId("studio-root")).toBeHidden();
    expect(new URL(page.url()).hash).toBe("");

    await page.keyboard.press("s");
    await expect(page.getByTestId("studio")).toBeVisible();
    await expect(page.getByTestId("view-studio")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("app-live")).toBeHidden();
    expect(new URL(page.url()).hash).toBe("#studio");
    // the app stays loaded behind the studio
    await expect(page.getByTestId("app-frame")).toHaveAttribute("src", /\/app\/\?twin=parent/);

    await page.getByTestId("view-app").click();
    await expect(page.getByTestId("app-frame")).toBeVisible();
    await expect(page.getByTestId("studio-root")).toBeHidden();
    expect(new URL(page.url()).hash).toBe("");

    // arrow keys move between the two views
    await page.getByTestId("view-app").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("view-studio")).toBeFocused();
    await expect(page.getByTestId("studio")).toBeVisible();
  });

  test("every feature switch updates the preview at once", async ({ page }) => {
    await ready(page);
    await openStudio(page);
    const MODULE_IDS = await moduleIds(page);
    for (const id of MODULE_IDS) {
      const sw = page.getByTestId(`st-mod-${id}`);
      await expect(sw).toBeEnabled();
      const was = await sw.isChecked();
      await sw.click();
      await expect(mod(page, id)).toHaveCount(was ? 0 : 1);
      await sw.click();
      await expect(mod(page, id)).toHaveCount(was ? 1 : 0);
    }
    // all off: the preview says so
    for (const id of MODULE_IDS) await page.getByTestId(`st-mod-${id}`).setChecked(false);
    await expect(page.getByTestId("st-empty")).toBeVisible();
    expect(new URL(page.url()).hash).toContain("m=");
  });

  test("the preview runs on the twin in the page: the heart-rate slider reaches the preview", async ({ page }) => {
    await ready(page);
    await openStudio(page);
    await page.getByTestId("slider-heart_rate").fill("150");
    await expect(mod(page, "hr").locator(".moq-w-big")).toHaveText("150");
    await expect(mod(page, "sleep")).toBeVisible();
    // a fault on the device side shows as an alert in the preview
    await page.getByTestId("fault-not_worn").click();
    await expect(mod(page, "alerts")).toContainText("the band is not worn");
    await page.getByTestId("fault-not_worn").click();
    // the workout card starts and stops
    await page.getByTestId("st-mod-workouts").check();
    await mod(page, "workouts").locator('button[data-key="start"]').click();
    await expect(mod(page, "workouts").locator('button[data-key="stop"]')).toBeVisible();
    await mod(page, "workouts").locator('button[data-key="stop"]').click();
    await expect(mod(page, "workouts").locator('button[data-key="stop"]')).toHaveCount(0);
  });

  test("every style switch updates the preview at once", async ({ page }) => {
    await ready(page);
    await openStudio(page);
    await page.getByTestId("st-tab-style").click();
    await expect(page.getByTestId("st-panel-style")).toBeVisible();
    await expect(page.getByTestId("st-panel-features")).toBeHidden();
    const app = page.getByTestId("st-app");
    const cssVar = (name: string) => app.evaluate((el, n) => getComputedStyle(el).getPropertyValue(n).trim(), name);

    for (const theme of ["night", "friendly", "clear"]) {
      await page.getByTestId(`st-theme-${theme}`).check();
      await expect(app).toHaveAttribute("data-theme", theme);
    }
    const nightBg = await (async () => {
      await page.getByTestId("st-theme-night").check();
      return cssVar("--moq-color-bg");
    })();
    await page.getByTestId("st-theme-clear").check();
    expect(await cssVar("--moq-color-bg")).not.toBe(nightBg);

    await page.getByTestId("st-brand").fill("#ff5500");
    await expect.poll(() => cssVar("--moq-color-brand")).toBe("#ff5500");
    await page.getByTestId("st-accent").fill("#112233");
    await expect.poll(() => cssVar("--moq-color-accent")).toBe("#112233");
    await page.getByTestId("st-brand-reset").click();
    await expect.poll(() => cssVar("--moq-color-brand")).not.toBe("#ff5500");

    for (const bg of ["tinted", "gradient", "plain"]) {
      await page.getByTestId(`st-background-${bg}`).check();
      await expect(app).toHaveAttribute("data-bg", bg);
    }
    await page.getByTestId("st-font").selectOption("mono");
    await expect.poll(() => app.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("JetBrains Mono");
    await page.getByTestId("st-font").selectOption("system");
    await expect.poll(() => app.evaluate((el) => getComputedStyle(el).fontFamily)).toContain("system-ui");

    await page.getByTestId("st-corners-sharp").check();
    await expect.poll(() => cssVar("--moq-radius-md")).toBe("4px");
    await page.getByTestId("st-corners-round").check();
    await expect.poll(() => cssVar("--moq-radius-md")).toBe("18px");

    await page.getByTestId("st-name").fill("peak pulse");
    await expect(page.getByTestId("st-app-name")).toHaveText("peak pulse");

    // the logo: shown from memory, never in the link
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
      "base64",
    );
    await page.getByTestId("st-logo").setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: png });
    await expect(page.getByTestId("st-app-logo")).toBeVisible();
    await expect(page.getByTestId("st-app-logo")).toHaveAttribute("src", /^blob:/);
    expect(page.url()).not.toContain("blob");
    await page.getByTestId("st-logo-remove").click();
    await expect(page.getByTestId("st-app-logo")).toBeHidden();
  });

  test("the footer: platform frames labelled preview, and the country picker sets language, formats and compliance", async ({ page }) => {
    await ready(page);
    await openStudio(page);
    const frame = page.getByTestId("st-frame");
    await expect(page.getByTestId("st-badge")).toHaveText("preview");
    for (const pf of ["android", "ios", "web"]) {
      await page.getByTestId(`st-platform-${pf}`).check();
      await expect(frame).toHaveAttribute("data-platform", pf);
      await expect(page.getByTestId("st-badge")).toBeVisible();
    }

    // no country: the strictest defaults
    await expect(page.getByTestId("st-compliance")).toHaveAttribute("data-region", "unknown");
    await page.getByTestId("st-country").selectOption("br");
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByTestId("st-app-name")).toHaveText("meu app de bem-estar");
    await expect(page.getByTestId("st-regimes")).toContainText("LGPD");
    await expect(page.getByTestId("st-regimes").locator("a")).toHaveAttribute("href", /\/MOQ1-dev\/moq1\/blob\/main\/docs\/compliance\/brazil-lgpd\.md$/);
    await expect(page.getByTestId("st-formats")).toContainText("12.345,6");

    await page.getByTestId("st-country").selectOption("us-ca");
    await expect(page.getByTestId("st-regimes")).toContainText("CCPA");
    await expect(page.getByTestId("st-formats")).toContainText("12,345.6");
    await expect(page.getByTestId("st-formats")).toContainText("miles");
    await expect(page.getByTestId("st-today")).toContainText("mi");

    await page.getByTestId("st-country").selectOption("de");
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "en"); // no german app text: english
    await expect(page.getByTestId("st-formats")).toContainText("12.345,6");
    await expect(page.getByTestId("st-compliance")).toHaveAttribute("data-region", "eu");
  });

  test("the URL round trip: a link reopens the same layout", async ({ page, context }) => {
    await ready(page);
    await openStudio(page);
    await page.getByTestId("st-mod-hr").setChecked(false);
    await page.getByTestId("st-mod-integrations").setChecked(true);
    await page.getByTestId("st-tab-style").click();
    await page.getByTestId("st-theme-friendly").check();
    await page.getByTestId("st-brand").fill("#aa3377");
    await page.getByTestId("st-background-gradient").check();
    await page.getByTestId("st-font").selectOption("system");
    await page.getByTestId("st-corners-sharp").check();
    await page.getByTestId("st-name").fill("gym club");
    await page.getByTestId("st-name").blur();
    await page.getByTestId("st-platform-android").check();
    await page.getByTestId("st-country").selectOption("fr");
    const link = page.url();
    expect(new URL(link).hash).toMatch(/^#studio&/);

    const other = await context.newPage();
    await ready(other, link.replace(/^https?:\/\/[^/]+/, ""));
    await expect(other.getByTestId("studio")).toBeVisible();
    await expect(other.getByTestId("view-studio")).toHaveAttribute("aria-selected", "true");
    await expect(other.getByTestId("st-panel-style")).toBeVisible();
    await expect(other.getByTestId("st-theme-friendly")).toBeChecked();
    await expect(other.getByTestId("st-background-gradient")).toBeChecked();
    await expect(other.getByTestId("st-corners-sharp")).toBeChecked();
    await expect(other.getByTestId("st-font")).toHaveValue("system");
    await expect(other.getByTestId("st-brand")).toHaveValue("#aa3377");
    await expect(other.getByTestId("st-name")).toHaveValue("gym club");
    await expect(other.getByTestId("st-platform-android")).toBeChecked();
    await expect(other.getByTestId("st-country")).toHaveValue("fr");
    const app = other.getByTestId("st-app");
    await expect(app).toHaveAttribute("data-theme", "friendly");
    await expect(app).toHaveAttribute("lang", "fr");
    await expect(other.getByTestId("st-frame")).toHaveAttribute("data-platform", "android");
    await expect(other.locator('[data-testid="st-modules"] > [data-module="hr"]')).toHaveCount(0);
    await expect(other.locator('[data-testid="st-modules"] > [data-module="integrations"]')).toHaveCount(1);
    expect(other.url()).toBe(link);
  });

  test("a link opened in the same tab (hashchange) switches to the studio and applies it", async ({ page }) => {
    await ready(page);
    await page.evaluate(() => {
      location.hash = "studio&th=night&pf=ios";
    });
    await expect(page.getByTestId("studio")).toBeVisible();
    await expect(page.getByTestId("st-app")).toHaveAttribute("data-theme", "night");
    await expect(page.getByTestId("st-frame")).toHaveAttribute("data-platform", "ios");
  });

  test("four languages: [L] relabels the studio; the device switch keeps it running", async ({ page }) => {
    await ready(page);
    await openStudio(page);
    const heading = page.getByTestId("studio").locator("h2").first();
    await expect(heading).toHaveText("build your app");
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    for (const text of ["crie seu app", "crea tu app", "crée ton app", "build your app"]) {
      await page.keyboard.press("l");
      await expect(heading).toHaveText(text);
    }
    await page.getByTestId("device-select").selectOption("ring-qc-01");
    await expect.poll(() => page.evaluate(() => window.moq1Playground?.deviceId)).toBe("ring-qc-01");
    await expect(mod(page, "hr").locator(".moq-w-big")).toHaveText(/^\d+$/);
    await expect(page.getByTestId("studio")).toBeVisible();
  });

  test("keyboard: the panel tabs move with the arrow keys and a switch toggles with space", async ({ page }) => {
    await ready(page);
    await openStudio(page);
    await page.getByTestId("st-tab-features").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("st-tab-style")).toBeFocused();
    await expect(page.getByTestId("st-panel-style")).toBeVisible();
    await page.keyboard.press("Home");
    await expect(page.getByTestId("st-tab-features")).toBeFocused();
    await page.getByTestId("st-mod-history").focus();
    await page.keyboard.press("Space");
    await expect(mod(page, "history")).toHaveCount(1);
  });

  test("reduced motion: the frame does not animate", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await ready(page, "/playground/?view=2d&lang=en#studio");
    await expect(page.getByTestId("studio")).toBeVisible();
    const duration = await page.getByTestId("st-frame").evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(duration.split(",").every((d) => parseFloat(d) === 0)).toBe(true);
    await context.close();
  });

  test("with the studio open: no CSP violation, no page error, no request to another origin", async ({ page, baseURL }) => {
    const problems: string[] = [];
    const origin = new URL(baseURL as string).origin;
    page.on("console", (m) => {
      if (/content security policy|refused to/i.test(m.text())) problems.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("request", (r) => {
      const url = r.url();
      if (!url.startsWith(origin) && !/^(data|blob):/.test(url)) problems.push(`request: ${url}`);
    });
    await ready(page, "/playground/?view=2d&lang=en#studio&m=hr.steps.sleep.workouts.history.goals.alerts.integrations&th=night&brand=ff5500&font=mono&pf=ios&cc=br");
    await expect(page.getByTestId("studio")).toBeVisible();
    await page.getByTestId("st-tab-style").click();
    await page.getByTestId("st-font").selectOption("inter");
    await page.getByTestId("st-corners-round").check();
    await page.getByTestId("lang-switch").click();
    await page.waitForTimeout(500);
    expect(problems).toEqual([]);
  });

  test("the starter is the default, the picker opens and closes, and start building opens its panel", async ({ page }) => {
    await ready(page);
    await openStudio(page);
    await expect(page.getByTestId("st-template")).toHaveText("starter");
    await expect(page.getByTestId("st-play")).toBeHidden();
    const change = page.getByTestId("st-change-template");
    await expect(page.getByTestId("st-picker")).toBeHidden();
    await expect(change).toHaveAttribute("aria-expanded", "false");
    await change.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("st-picker")).toBeVisible();
    await expect(change).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("st-tpl-starter")).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("st-picker")).toBeHidden();
    await expect(change).toHaveAttribute("aria-expanded", "false");
    await expect(change).toBeFocused();
    // the button toggles too
    await change.click();
    await expect(page.getByTestId("st-picker")).toBeVisible();
    await change.click();
    await expect(page.getByTestId("st-picker")).toBeHidden();
    // start building is a real button that opens the build panel (build.spec.ts covers what is in it)
    await page.getByTestId("st-start").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("st-build")).toBeVisible();
    await expect(page.getByTestId("st-start")).toHaveAttribute("aria-expanded", "true");
    expect(new URL(page.url()).pathname).toBe("/playground/");
  });
});
