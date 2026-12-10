// The studio's eight templates (apps/templates/): each loads by link and from the picker, plays its
// sample recording on the twin, shows its key widgets with live content, still renders on the ring,
// speaks four languages, keeps the minors note for the school template only, stays inside the page's
// origin and exports a simulated-data file on the user's click.
//
// The list of templates is read from apps/templates/*/template.json at test time; the first test
// pins the eight ids on purpose, so a new folder fails it until someone checks its key widgets here.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const TEMPLATES_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../templates");

interface Tpl {
  id: string;
  title: Record<string, string>;
  appName: Record<string, string>;
  modules: string[];
  keyWidgets: string[];
  minors: boolean;
  samples: Record<string, { recording: string; speed: number }>;
  theme: string;
}

const TPLS: Tpl[] = fs
  .readdirSync(TEMPLATES_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(TEMPLATES_DIR, d.name, "template.json")))
  .map((d) => {
    const read = (f: string) => JSON.parse(fs.readFileSync(path.join(TEMPLATES_DIR, d.name, f), "utf8"));
    const t = read("template.json");
    const b = read("brand.json");
    return { ...t, theme: b.theme ?? "clear" } as Tpl;
  })
  .sort((a, b) => a.id.localeCompare(b.id));

const url = (id: string, extra = "") => `/playground/?view=2d&lang=en${extra}#studio&t=${id}`;

async function ready(page: Page, to: string): Promise<void> {
  await page.goto(to);
  await expect(page.getByTestId("view")).toHaveAttribute("data-view", /^(2d|3d)$/);
  await expect.poll(() => page.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
}

const mod = (page: Page, id: string) => page.locator(`[data-testid="st-modules"] > [data-module="${id}"]`);

async function useRing(page: Page): Promise<void> {
  await page.getByTestId("device-select").selectOption("ring-qc-01");
  await expect.poll(() => page.evaluate(() => window.moq1Playground?.deviceId)).toBe("ring-qc-01");
}

async function renderedModules(page: Page): Promise<string[]> {
  return page.locator('[data-testid="st-modules"] > [data-module]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.module ?? ""));
}

/** One key widget shows something live (and, where it is cheap, reacts to a click). */
async function checkModule(page: Page, id: string, interact: boolean): Promise<void> {
  const m = mod(page, id);
  await expect(m).toBeVisible();
  switch (id) {
    case "hr":
      await expect(m.locator(".moq-w-big")).toHaveText(/^\d+$/);
      break;
    case "device":
      await expect(m.locator(".moq-w-big")).toHaveText(/^\d+\s?%$/);
      break;
    case "minutes":
      await expect(m.getByRole("progressbar")).toBeVisible();
      break;
    case "workouts":
      await expect(m.locator('button[data-key="start"]')).toBeVisible();
      break;
    case "zones":
      await expect(m.locator("[data-zone]")).not.toHaveCount(0);
      await expect(m.locator("li[data-zone]")).toHaveCount(5);
      await expect(m.locator(".st-zone-now")).toHaveText(/\S/);
      break;
    case "clients":
      await expect(m.locator("li")).toHaveCount(3);
      await expect(m.locator('li[data-live="true"]')).toHaveCount(1);
      break;
    case "class":
      await expect(m.getByTestId("st-class-total")).toHaveText(/^[\d,]+$/);
      break;
    case "weekly":
      await expect(m).toContainText(/nights logged: \d+/);
      await expect(m).toContainText(/average steps: [\d,]+/);
      break;
    case "steps":
    case "goals":
      await expect(m.getByRole("progressbar")).toBeVisible();
      await expect(m).toContainText(/\d/);
      break;
    case "sleep":
    case "history":
    case "streak":
      // a number on the card: a duration, a time or a day count, not only the title
      await expect(m).toContainText(/\d/);
      break;
    case "alerts":
      if (!interact) break;
      // a fault on the device side shows as an alert, and goes away again
      await page.getByTestId("fault-not_worn").click();
      await expect(m).toContainText("the band is not worn");
      await page.getByTestId("fault-not_worn").click();
      await expect(m).not.toContainText("the band is not worn");
      break;
    case "breathing": {
      if (!interact) break;
      await m.locator('button[data-key="start"]').click();
      await expect(m.locator('button[data-key="stop"]')).toBeVisible();
      await expect(m.locator(".st-breath")).toHaveAttribute("data-phase", /^(in|out)$/);
      await m.locator('button[data-key="stop"]').click();
      await expect(m.locator('button[data-key="start"]')).toBeVisible();
      break;
    }
    case "consent":
      if (!interact) break;
      await m.locator('input[data-key="agree"]').check();
      await m.locator('button[data-key="join"]').click();
      await expect(m.locator(".st-card-ok")).toBeVisible();
      break;
    case "sessions":
      if (!interact) break;
      await expect(m.locator('button[data-key^="play-"]').first()).toBeVisible();
      break;
    case "export":
      await expect(m.locator('button[data-key="export"]')).toBeVisible();
      break;
    case "team":
      if (!interact) break;
      await m.locator('button[data-key="join"]').click();
      await expect(m.locator(".moq-w-you")).toHaveCount(1);
      break;
    case "checkin":
      if (!interact) break;
      await m.locator('button[data-key="check-in"]').click();
      await expect(m.locator(".moq-w-ok")).toBeVisible();
      break;
    case "routine": {
      if (!interact) break;
      await expect(m).toContainText("0 of 4 done");
      await m.locator('input[data-key="routine-screens"]').check();
      await expect(m).toContainText("1 of 4 done");
      break;
    }
    default:
      break;
  }
}

test.describe("the studio's templates", () => {
  test("every template folder is covered by this file", () => {
    expect(TPLS.map((t) => t.id)).toEqual(["calm", "family", "gym", "personal", "research", "school", "sleep", "team"]);
  });

  for (const tpl of TPLS) {
    test(`${tpl.id}: loads by link, and from the picker plays its sample with live key widgets`, async ({ page }) => {
      // (a) by link: the layout, no sample
      await ready(page, url(tpl.id));
      await expect(page.getByTestId("studio")).toBeVisible();
      await expect(page.getByTestId("st-template")).toHaveText(tpl.title.en as string);
      await expect(page.getByTestId("st-tpl-" + tpl.id)).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByTestId("st-app")).toHaveAttribute("data-theme", tpl.theme);
      await expect(page.getByTestId("st-app-name")).toHaveText(tpl.appName.en as string);
      await expect.poll(() => renderedModules(page)).toEqual(expect.arrayContaining(tpl.modules));
      expect((await renderedModules(page)).sort()).toEqual([...tpl.modules].sort());
      expect(new URL(page.url()).hash).toBe(`#studio&t=${tpl.id}`);

      // (b) from the picker on a fresh page
      await ready(page, "/playground/?view=2d&lang=en#studio");
      await expect(page.getByTestId("st-template")).toHaveText("starter");
      await expect(page.getByTestId("st-play")).toBeHidden();
      await page.getByTestId("st-change-template").click();
      await expect(page.getByTestId("st-picker")).toBeVisible();
      await expect(page.getByTestId("st-change-template")).toHaveAttribute("aria-expanded", "true");
      await page.getByTestId(`st-tpl-${tpl.id}`).click();
      await expect(page.getByTestId("st-picker")).toBeHidden();
      await expect(page.getByTestId("st-template")).toHaveText(tpl.title.en as string);
      await expect(page.getByTestId("st-play")).toBeVisible();

      const sample = tpl.samples["band-qc-01"] as { recording: string; speed: number };
      await expect
        .poll(() => page.evaluate(() => window.moq1Playground?.host.snapshot().recording?.name ?? null))
        .toBe(sample.recording);
      await expect(page.getByTestId("st-message")).toContainText("playing");
      expect(new URL(page.url()).hash).toContain(`t=${tpl.id}`);
      expect((await renderedModules(page)).sort()).toEqual([...tpl.modules].sort());
      await expect(page.getByTestId("st-app")).toHaveAttribute("data-theme", tpl.theme);

      for (const id of tpl.keyWidgets) await checkModule(page, id, true);
      // the shared widgets that are not key widgets still show live numbers
      if (tpl.modules.includes("hr")) await checkModule(page, "hr", false);
    });

    test(`${tpl.id}: on the ring the key widgets still render`, async ({ page }) => {
      await ready(page, url(tpl.id));
      await expect(page.getByTestId("st-template")).toHaveText(tpl.title.en as string);
      await useRing(page);
      await expect.poll(() => renderedModules(page)).toEqual(expect.arrayContaining(tpl.modules));
      // the ring answers with its own sample list: the template's sample falls back to resting
      await page.getByTestId("st-play").click();
      await expect
        .poll(() => page.evaluate(() => window.moq1Playground?.host.snapshot().recording?.name ?? null))
        .toBe(tpl.samples["ring-qc-01"]?.recording ?? "resting");
      // sessions and export wait for the study consent, so that one card is used even here
      for (const id of tpl.keyWidgets) await checkModule(page, id, id === "consent");
    });
  }

  test("a template picked on the band and then the ring: the sample follows the device", async ({ page }) => {
    await ready(page, "/playground/?view=2d&lang=en#studio");
    await useRing(page);
    await page.getByTestId("st-change-template").click();
    await page.getByTestId("st-tpl-sleep").click();
    await expect
      .poll(() => page.evaluate(() => window.moq1Playground?.host.snapshot().recording?.name ?? null))
      .toBe("resting");
  });

  test("four languages: the template's own words, the minors note for school only", async ({ page }) => {
    const school = TPLS.find((t) => t.id === "school") as Tpl;
    const gym = TPLS.find((t) => t.id === "gym") as Tpl;
    await ready(page, `/playground/?view=2d&lang=pt#studio&t=school`);
    await expect(page.getByTestId("st-template")).toHaveText(school.title["pt-BR"] as string);
    // the privacy block is gone from the studio; the minors note is now on the template's own card
    await expect(page.getByTestId("st-minors")).toHaveCount(0);
    await page.getByTestId("st-change-template").click();
    await expect(page.getByTestId("st-tpl-school").locator(".st-tpl-minors")).toBeVisible();
    await expect(page.getByTestId("st-tpl-gym").locator(".st-tpl-minors")).toHaveCount(0);

    await ready(page, `/playground/?view=2d&lang=en#studio&t=school&cc=fr`);
    await expect(page.getByTestId("st-app-name")).toHaveText(school.appName.fr as string);

    for (const [lang, key] of [
      ["es", "es"],
      ["fr", "fr"],
      ["en", "en"],
    ] as const) {
      await ready(page, `/playground/?view=2d&lang=${lang}#studio&t=gym`);
      await expect(page.getByTestId("st-template")).toHaveText(gym.title[key] as string);
    }
    await expect(page.getByTestId("st-compliance")).toHaveCount(0);
  });

  test("loading every template: no CSP violation, no page error, no request to another origin", async ({ page, baseURL }) => {
    const problems: string[] = [];
    const origin = new URL(baseURL as string).origin;
    page.on("console", (m) => {
      if (/content security policy|refused to/i.test(m.text())) problems.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("request", (r) => {
      const u = r.url();
      if (!u.startsWith(origin) && !/^(data|blob):/.test(u)) problems.push(`request: ${u}`);
    });
    for (const tpl of TPLS) {
      await ready(page, url(tpl.id));
      await expect(page.getByTestId("st-template")).toHaveText(tpl.title.en as string);
      await page.getByTestId("st-change-template").click();
      await page.getByTestId(`st-tpl-${tpl.id}`).click();
      await expect(page.getByTestId("st-message")).toContainText("playing");
    }
    await page.waitForTimeout(500);
    expect(problems).toEqual([]);
  });

  test("the export button downloads a json file of simulated data and sends nothing out", async ({ page, baseURL }) => {
    const outside: string[] = [];
    const origin = new URL(baseURL as string).origin;
    page.on("request", (r) => {
      const u = r.url();
      if (!u.startsWith(origin) && !/^(data|blob):/.test(u)) outside.push(u);
    });
    await ready(page, url("research"));
    const card = mod(page, "export");
    // the export waits for consent
    await expect(card.locator('button[data-key="export"]')).toHaveCount(0);
    await checkModule(page, "consent", true);
    await expect(card.locator('button[data-key="export"]')).toBeVisible();
    const downloading = page.waitForEvent("download");
    await card.locator('button[data-key="export"]').click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/\.json$/);
    const file = await download.path();
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    expect(data.simulated).toBe(true);
    expect(data.schema).toBe("moq1.studio.export.v1");
    await expect(card).toContainText("exported");
    expect(outside).toEqual([]);
  });
});
