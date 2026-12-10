// The studio ("app config") is the whole app side of the Playground: it is there at load with no
// fragment in the address, the hosted app sits next to it (never reloaded by what the builder does),
// the [S] key opens start building, a #studio link applies; every switch updates the preview at once;
// the arrows order the screen; the footer frames and country picker work; the whole state survives a
// round trip through the URL. (demo-path.spec.ts and wiring.spec.ts are not touched by this file.)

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

// the studio is already there: this only says so (and keeps the call sites short)
async function openStudio(page: Page): Promise<void> {
  await expect(page.getByTestId("studio")).toBeVisible();
}

const mod = (page: Page, id: string) => page.locator(`[data-testid="st-modules"] > [data-module="${id}"]`);
const shown = (page: Page) =>
  page.locator('[data-testid="st-modules"] > [data-module]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.module ?? ""));
const listed = (page: Page) =>
  page.locator('[data-testid="st-switches"] > li[data-module]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.module ?? ""));
const hashOf = (page: Page) => new URL(page.url()).hash;
const FRAME_MARK = "kept-by-the-studio-test";

test.describe("the studio", () => {
  test("it is the app side at load, with no fragment; the hosted app is next to it and is never reloaded by it", async ({ page }) => {
    await ready(page);
    await expect(page.getByTestId("studio")).toBeVisible();
    await expect(page.getByTestId("studio").locator("h2").first()).toHaveText("app config");
    // no switch between views any more
    await expect(page.getByTestId("view-app")).toHaveCount(0);
    await expect(page.getByTestId("view-studio")).toHaveCount(0);
    expect(hashOf(page)).toBe("");
    // the proof stays visible: the hosted app, with its caption, over the twin
    await expect(page.getByTestId("app-live")).toBeVisible();
    await expect(page.getByTestId("app-frame")).toBeVisible();
    await expect(page.getByTestId("app-caption")).toContainText("over the spec's bytes");
    await expect(page.getByTestId("app-frame")).toHaveAttribute("src", /\/app\/\?twin=parent/);
    await expect(page.frameLocator('[data-testid="app-frame"]').getByTestId("link-status")).toHaveAttribute("data-state", "connected");

    // studio actions do not reload the frame: its document keeps a mark
    await page.evaluate((m) => {
      (document.getElementById("app-frame") as HTMLIFrameElement).contentWindow!.name = m;
    }, FRAME_MARK);
    await page.getByTestId("st-mod-history").check();
    await page.getByTestId("st-tab-style").click();
    await page.getByTestId("st-theme-night").check();
    await page.getByTestId("st-platform-ios").check();
    await page.getByTestId("st-change-template").click();
    await page.getByTestId("st-tpl-gym").click();
    await page.getByTestId("st-start").click();
    await expect(page.getByTestId("st-build")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByTestId("lang-switch").click();
    expect(await page.evaluate(() => (document.getElementById("app-frame") as HTMLIFrameElement).contentWindow!.name)).toBe(FRAME_MARK);
    // the studio only writes the fragment once something changed
    expect(hashOf(page)).toMatch(/^#studio&/);
  });

  test("the app frame sits next to the studio on a wide pane and under it on a narrower one", async ({ page }) => {
    await page.setViewportSize({ width: 2000, height: 1000 });
    await ready(page);
    const box = async (id: string) => (await page.getByTestId(id).boundingBox()) as { x: number; y: number; width: number; height: number };
    const wide = { studio: await box("studio-root"), app: await box("app-live") };
    expect(wide.app.x).toBeGreaterThan(wide.studio.x + wide.studio.width - 2); // to the right
    expect(Math.abs(wide.app.y - wide.studio.y)).toBeLessThan(40); // at the same height
    await page.setViewportSize({ width: 1280, height: 800 });
    const narrow = { studio: await box("studio-root"), app: await box("app-live") };
    expect(narrow.app.y).toBeGreaterThan(narrow.studio.y + narrow.studio.height - 2); // under it
    // the device side still has room for its controls at the 2/5 width
    const device = await box("pane-device");
    expect(device.width).toBeGreaterThan(420);
  });

  test("[S] opens and closes start building, and the address stays as it was", async ({ page }) => {
    await ready(page);
    expect(hashOf(page)).toBe("");
    await page.keyboard.press("s");
    await expect(page.getByTestId("st-build")).toBeVisible();
    await expect(page.getByTestId("st-start")).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("st-start")).toBeFocused();
    expect(hashOf(page)).toBe("");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("st-build")).toBeHidden();
    await page.keyboard.press("s");
    await expect(page.getByTestId("st-build")).toBeVisible();
    await page.keyboard.press("s");
    await expect(page.getByTestId("st-build")).toBeHidden();
    await expect(page.getByTestId("st-start")).toHaveAttribute("aria-expanded", "false");
    // the button wears its key
    await expect(page.getByTestId("st-start")).toHaveText("[S] start building");
    await expect(page.getByTestId("st-start").locator(".key")).toHaveText("[S]");
  });

  test("on a narrow screen [S] selects the app config tab, then opens start building", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ready(page);
    await expect(page.getByTestId("tab-app")).toHaveText("app config");
    await expect(page.getByTestId("pane-app")).toBeHidden();
    await page.keyboard.press("s");
    await expect(page.getByTestId("pane-app")).toBeVisible();
    await expect(page.getByTestId("tab-app")).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("st-build")).toBeVisible();
  });

  test("a plain load writes no fragment; the first change writes one", async ({ page }) => {
    await ready(page);
    await page.waitForTimeout(300);
    expect(hashOf(page)).toBe("");
    await page.getByTestId("st-mod-history").check();
    expect(hashOf(page)).toBe("#studio&m=hr.steps.sleep.goals.alerts.history");
  });

  test("the arrows order the screen: buttons, keyboard, focus, announcement, preview and fragment", async ({ page }) => {
    await ready(page);
    expect(await shown(page)).toEqual(["hr", "steps", "sleep", "goals", "alerts"]);
    // the list: the modules that are on first, in screen order; then the ones that are off, in the fixed order
    expect((await listed(page)).slice(0, 5)).toEqual(["hr", "steps", "sleep", "goals", "alerts"]);
    expect((await listed(page)).slice(5, 8)).toEqual(["workouts", "history", "integrations"]);
    // the ends are disabled; an off module has no arrows
    await expect(page.getByTestId("st-up-hr")).toBeDisabled();
    await expect(page.getByTestId("st-down-hr")).toBeEnabled();
    await expect(page.getByTestId("st-down-alerts")).toBeDisabled();
    await expect(page.getByTestId("st-up-integrations")).toBeHidden();
    await expect(page.getByTestId("st-down-integrations")).toBeHidden();
    await expect(page.getByTestId("st-down-hr")).toHaveAttribute("aria-label", "move live heart rate down");
    await expect(page.getByTestId("st-up-steps")).toHaveAttribute("aria-label", "move steps up");
    expect(await page.getByTestId("st-down-hr").evaluate((e) => e.tagName)).toBe("BUTTON");

    // keyboard: tab to the button, enter moves, focus stays on the same button of the moved row
    await page.getByTestId("st-mod-hr").focus();
    await page.keyboard.press("Tab"); // [↑] of the first row is disabled, so the next stop is [↓]
    await expect(page.getByTestId("st-down-hr")).toBeFocused();
    await page.keyboard.press("Enter");
    expect(await shown(page)).toEqual(["steps", "hr", "sleep", "goals", "alerts"]);
    await expect(page.getByTestId("st-down-hr")).toBeFocused();
    await expect(page.getByTestId("st-message")).toHaveText("live heart rate is now 2 of 5");
    expect(await page.getByTestId("st-message").getAttribute("role")).toBe("status");
    expect(hashOf(page)).toContain("m=steps.hr.sleep.goals.alerts");
    await page.keyboard.press("Space");
    expect(await shown(page)).toEqual(["steps", "sleep", "hr", "goals", "alerts"]);
    await expect(page.getByTestId("st-down-hr")).toBeFocused();
    await expect(page.getByTestId("st-message")).toHaveText("live heart rate is now 3 of 5");
    expect((await listed(page)).slice(0, 5)).toEqual(["steps", "sleep", "hr", "goals", "alerts"]);

    // up works too, and at the end the focus goes to the other arrow (this one is now disabled)
    await page.getByTestId("st-up-alerts").click();
    await page.getByTestId("st-up-alerts").click();
    await page.getByTestId("st-up-alerts").click();
    await page.getByTestId("st-up-alerts").click();
    expect(await shown(page)).toEqual(["alerts", "steps", "sleep", "hr", "goals"]);
    await expect(page.getByTestId("st-up-alerts")).toBeDisabled();
    await expect(page.getByTestId("st-down-alerts")).toBeFocused();
    await expect(page.getByTestId("st-message")).toHaveText("alerts is now 1 of 5");

    // switching a module on appends it to the end of the screen; off leaves the order alone
    await page.getByTestId("st-mod-integrations").check();
    expect(await shown(page)).toEqual(["alerts", "steps", "sleep", "hr", "goals", "integrations"]);
    expect((await listed(page)).slice(0, 6)).toEqual(["alerts", "steps", "sleep", "hr", "goals", "integrations"]);
    await page.getByTestId("st-mod-steps").uncheck();
    expect(await shown(page)).toEqual(["alerts", "sleep", "hr", "goals", "integrations"]);
    await page.getByTestId("st-mod-steps").check();
    expect(await shown(page)).toEqual(["alerts", "sleep", "hr", "goals", "integrations", "steps"]);

    // the fragment carries the order and a link reopens it
    const link = hashOf(page);
    expect(link).toContain("m=alerts.sleep.hr.goals.integrations.steps");
    await ready(page, `/playground/?view=2d&lang=en${link}`);
    expect(await shown(page)).toEqual(["alerts", "sleep", "hr", "goals", "integrations", "steps"]);
    expect((await listed(page)).slice(0, 6)).toEqual(["alerts", "sleep", "hr", "goals", "integrations", "steps"]);
  });

  test("an old link with the modules in the fixed order, a link with another order, and bad ids", async ({ page }) => {
    await ready(page, "/playground/?view=2d&lang=en#studio&m=sleep.hr.nope.sleep.steps");
    expect(await shown(page)).toEqual(["sleep", "hr", "steps"]);
    await page.evaluate(() => {
      location.hash = "studio&m=steps.sleep.hr";
    });
    await expect.poll(() => shown(page)).toEqual(["steps", "sleep", "hr"]);
  });

  test("the arrows speak the page's language", async ({ page }) => {
    await ready(page, "/playground/?view=2d&lang=pt");
    await expect(page.getByTestId("st-down-hr")).toHaveAttribute("aria-label", "mover frequência cardíaca ao vivo para baixo");
    await page.getByTestId("st-down-hr").click();
    await expect(page.getByTestId("st-message")).toHaveText("frequência cardíaca ao vivo agora é 2 de 5");
    await ready(page, "/playground/?view=2d&lang=es");
    await expect(page.getByTestId("st-up-steps")).toHaveAttribute("aria-label", "subir pasos");
    await ready(page, "/playground/?view=2d&lang=fr");
    await expect(page.getByTestId("st-up-steps")).toHaveAttribute("aria-label", "monter pas");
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

  test("the footer: platform frames labelled preview, and the country picker sets language and formats", async ({ page }) => {
    await ready(page);
    await openStudio(page);
    const frame = page.getByTestId("st-frame");
    await expect(page.getByTestId("st-badge")).toHaveText("preview");
    for (const pf of ["android", "ios", "web"]) {
      await page.getByTestId(`st-platform-${pf}`).check();
      await expect(frame).toHaveAttribute("data-platform", pf);
      await expect(page.getByTestId("st-badge")).toBeVisible();
    }

    // no privacy block any more: the strictest defaults apply silently, the config keeps the countries
    await expect(page.getByTestId("st-compliance")).toHaveCount(0);
    await expect(page.getByTestId("st-regimes")).toHaveCount(0);
    await page.getByTestId("st-country").selectOption("br");
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByTestId("st-app-name")).toHaveText("meu app de bem-estar");
    await expect(page.getByTestId("st-formats")).toContainText("12.345,6");

    await page.getByTestId("st-country").selectOption("us-ca");
    await expect(page.getByTestId("st-formats")).toContainText("12,345.6");
    await expect(page.getByTestId("st-formats")).toContainText("miles");
    await expect(page.getByTestId("st-today")).toContainText("mi");

    await page.getByTestId("st-country").selectOption("de");
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "en"); // no german app text: english
    await expect(page.getByTestId("st-formats")).toContainText("12.345,6");
  });

  test("one small link to the privacy and disclaimer section of the legal page, in the page's language", async ({ page }) => {
    await ready(page);
    const link = page.getByTestId("st-legal-link");
    await expect(link).toHaveText("privacy and disclaimer");
    await expect(link).toHaveAttribute("href", "/legal/?lang=en#app-privacy");
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    for (const [lang, text] of [
      ["pt", "privacidade e aviso legal"],
      ["es", "privacidad y aviso legal"],
      ["fr", "confidentialité et avertissement"],
      ["en", "privacy and disclaimer"],
    ]) {
      await page.keyboard.press("l"); // [L] cycles the page language: the link follows it
      await expect(link).toHaveText(text as string);
      await expect(link).toHaveAttribute("href", `/legal/?lang=${lang}#app-privacy`);
    }
  });

  test("phone frames: the preview badge has its own strip and never covers the app's last row", async ({ page }) => {
    await ready(page, "/playground/?view=2d&lang=pt#studio&t=gym&pf=ios&cc=br");
    const app = page.getByTestId("st-app");
    const badge = page.getByTestId("st-badge");
    await expect(badge).toBeVisible();
    await app.evaluate((el) => (el.scrollTop = el.scrollHeight));
    const a = (await app.boundingBox()) as { y: number; height: number };
    const b = (await badge.boundingBox()) as { y: number; height: number };
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height - 1); // below the scroll box, not over it
    const last = (await page.locator('[data-testid="st-modules"] > [data-module]:last-child').boundingBox()) as { y: number; height: number };
    expect(last.y + last.height).toBeLessThanOrEqual(a.y + a.height + 1);
    // the zones card's last row is fully visible once scrolled to
    const row = page.locator('[data-module="zones"] .st-zones-list li:last-child');
    await row.scrollIntoViewIfNeeded();
    const r = (await row.boundingBox()) as { y: number; height: number };
    expect(r.y + r.height).toBeLessThanOrEqual(b.y);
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
    await expect(heading).toHaveText("app config");
    await page.locator("body").click({ position: { x: 1, y: 1 } });
    for (const text of ["configuração do app", "configuración de la app", "configuration de l'app", "app config"]) {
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
