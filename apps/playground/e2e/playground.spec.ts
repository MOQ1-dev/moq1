// Smoke tests of the Playground against the repo's site/ folder, served with the headers of
// site/_headers (so the real Content-Security-Policy applies). Needs `npm run build` here and
// `npm run build:site` in apps/whitelabel-web first (see README.md).
//
// The page has no hosted app: the app config studio's preview is the one app, and it talks to the
// twin over the spec's bytes. The tests marked "[app]" read that preview; the standalone white-label
// app at /app/ (site/app/) is still checked on its own.
// Everything runs in the browser: the twin is the page's own, there is no server to start.

import { expect, test, type Page } from "@playwright/test";
import { createDeviceCodec } from "../../../sdk/ts/src/index";

const heartRate = (page: Page) => page.evaluate(() => window.moq1Playground?.host.snapshot().heart_rate);
/** A module of the preview, and the pieces the tests read. */
const preview = (page: Page, id: string) => page.locator(`[data-testid="st-modules"] > [data-module="${id}"]`);
const bpm = (page: Page) => preview(page, "hr").locator(".moq-w-big");
const LAYOUT = "#studio&m=hr.steps.alerts.device";

/** The page is ready when the twin exists and the device view has drawn. */
async function open(page: Page, query = ""): Promise<void> {
  await page.goto(`/playground/${query}`);
  await expect(page.getByTestId("view")).toHaveAttribute("data-view", /^(2d|3d)$/);
  await expect.poll(() => page.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
}

/** The preview's link is up: the device widget says connected and a reading came back as bytes. */
async function previewUp(page: Page): Promise<void> {
  await expect(preview(page, "device").locator(".moq-w-link")).toHaveClass(/moq-w-link-connected/);
  await expect(bpm(page)).toHaveText(/^\d+$/);
}

test.describe("the page", () => {
  test("shows the split view: the device on the left, the app config with its preview on the right, and no iframe", async ({ page }) => {
    await open(page, "?view=2d");
    const device = await page.getByTestId("pane-device").boundingBox();
    const config = await page.getByTestId("pane-app").boundingBox();
    expect(device && config).toBeTruthy();
    expect(device!.x + device!.width).toBeLessThanOrEqual(config!.x + 1);
    await expect(page.getByTestId("studio")).toBeVisible();
    await expect(page.getByTestId("st-app")).toBeVisible();
    // the hosted app is gone: no frame, no frame test ids
    await expect(page.locator("iframe")).toHaveCount(0);
    for (const gone of ["app-frame", "app-live", "app-caption"]) await expect(page.getByTestId(gone)).toHaveCount(0);
    await expect(page.getByTestId("sim-banner")).toContainText("simulated");
    await expect(page.getByTestId("tab-device")).toBeHidden(); // the tabs are for narrow screens
  });

  test("the LED pulses at the twin's heart rate", async ({ page }) => {
    await open(page, "?view=2d");
    await page.getByTestId("slider-heart_rate").fill("88");
    await expect(page.getByTestId("view")).toHaveAttribute("data-bpm", "88");
    expect(await heartRate(page)).toBe(88);
    await expect(page.locator('[data-testid="view"] .beat')).toHaveAttribute("data-pulsing", "true");
    await expect(page.getByTestId("val-heart_rate")).toHaveText("88");
    await page.getByTestId("slider-heart_rate").fill("120");
    await expect(page.getByTestId("view")).toHaveAttribute("data-bpm", "120");
  });

  test("the shared device-status tile shows the twin's battery and follows the page language", async ({ page }) => {
    await open(page, "?view=2d&lang=en");
    const tile = page.getByTestId("device-status");
    await expect(tile).toHaveAttribute("data-theme", "night");
    await expect(tile.locator(".moq-w-title")).toHaveText("device");
    await page.getByTestId("slider-battery").fill("50");
    await expect(tile).toContainText("50%");
    await expect(tile).toContainText("connected");
    await expect(tile).toContainText("worn");
    await page.getByTestId("fault-not_worn").click();
    await expect(tile).toContainText("not worn");
    // the language button goes en -> pt
    await page.locator("#lang").click();
    await expect(tile.locator(".moq-w-title")).toHaveText("dispositivo");
    await expect(tile).toContainText("50%");
    await expect(tile).toContainText("fora do pulso");
  });

  test("a fault locks the controls it holds, and a value set by hand ends the recording", async ({ page }) => {
    await open(page, "?view=2d");
    await expect(page.getByTestId("val-recording")).toContainText("resting");
    await page.getByTestId("slider-battery").fill("50");
    await expect(page.getByTestId("val-battery")).toHaveText("50");
    await expect(page.getByTestId("rec-status")).toContainText("no recording");
    await page.getByTestId("fault-low_battery").click();
    await expect(page.getByTestId("fault-low_battery")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("slider-battery")).toBeDisabled();
    await expect(page.getByTestId("held-battery")).toBeVisible();
    await page.getByTestId("fault-low_battery").click();
    await expect(page.getByTestId("slider-battery")).toBeEnabled();
    await expect(page.getByTestId("held-battery")).toBeHidden();
    await page.getByTestId("fault-not_worn").click();
    await expect(page.getByTestId("toggle-worn")).toBeDisabled();
    await expect(page.getByTestId("val-worn")).toHaveText("no");
  });

  test("recordings play, stop and loop from the controls", async ({ page }) => {
    await open(page, "?view=2d");
    await expect(page.getByTestId("rec-select").locator("option")).toHaveText(["resting", "sleep-night", "workout"]);
    await page.getByTestId("rec-stop").click();
    await expect(page.getByTestId("rec-status")).toContainText("no recording");
    await page.getByTestId("rec-select").selectOption("workout");
    await page.getByTestId("rec-speed").selectOption("10");
    await page.getByTestId("rec-play").click();
    await expect(page.getByTestId("rec-status")).toContainText("playing: workout");
    await expect(page.getByTestId("val-recording")).toContainText("workout");
  });

  test("the recording picker keeps its choice while another recording plays, and play uses it", async ({ page }) => {
    await open(page, "?view=2d");
    const select = page.getByTestId("rec-select");
    await expect(page.getByTestId("val-recording")).toContainText("resting");
    await expect(select).toHaveValue("resting");
    // the reported bug: choosing sleep-night, a speed or loop jumped back to "resting"
    await select.selectOption("sleep-night");
    await page.getByTestId("rec-speed").selectOption("60");
    await page.getByTestId("rec-loop").uncheck();
    await page.getByTestId("log").focus(); // the select loses focus; the twin keeps ticking
    await page.waitForTimeout(600); // a dozen ticks
    await expect(select).toHaveValue("sleep-night");
    await expect(page.getByTestId("rec-speed")).toHaveValue("60");
    await expect(page.getByTestId("rec-loop")).not.toBeChecked();
    // nothing changed on the twin yet: resting still plays and says so
    await expect(page.getByTestId("rec-status")).toContainText("playing: resting");
    await page.getByTestId("rec-play").click();
    await expect(page.getByTestId("val-recording")).toContainText("sleep-night");
    await expect(page.getByTestId("rec-status")).toContainText("playing: sleep-night");
    await page.waitForTimeout(600);
    await expect(select).toHaveValue("sleep-night");
    await expect(page.getByTestId("rec-speed")).toHaveValue("60");
  });

  test("the recording time is whole seconds in m:ss, the same in the live value and the status", async ({ page }) => {
    await open(page, "?view=2d");
    // the panel draws on the next animation frame: wait for the first draw (a busy machine is slow)
    await expect(page.getByTestId("val-recording")).toContainText("resting");
    const same = () =>
      page.evaluate(() => {
        const live = document.querySelector('[data-testid="val-recording"]')?.textContent ?? "";
        const status = document.querySelector('[data-testid="rec-status"]')?.textContent ?? "";
        return { live, inStatus: status.includes(live), status };
      });
    for (let i = 0; i < 4; i++) {
      const s = await same();
      expect(s.live).toMatch(/^resting \d+:\d\d\/30:00$/);
      expect(s.inStatus, `status "${s.status}" shows "${s.live}"`).toBe(true);
      expect(s.status).not.toMatch(/\d\.\d/); // no decimals
      await page.waitForTimeout(400);
    }
  });

  test("the packet log shows decoded packets, newest first, with confidence tags", async ({ page }) => {
    await open(page, "?view=2d");
    // A request through the shared twin, as the app would send it. The bytes come from the SDK
    // codec (the spec), not from this file.
    const request = Array.from(createDeviceCodec("band-qc-01").encode("battery"));
    await page.evaluate((bytes) => {
      const host = window.moq1Playground!.host;
      host.write(host.uartWriteUuid(), bytes);
    }, request);
    const rows = page.getByTestId("log-row");
    await expect(rows.first()).toBeVisible();
    expect(await rows.count()).toBeGreaterThanOrEqual(2);
    // newest first: the device's answer to the request is listed above the request itself
    const dirs = await rows.evaluateAll((els) => els.map((e) => e.querySelector("td.dir")?.textContent ?? ""));
    const firstIn = dirs.indexOf("in");
    expect(firstIn).toBeGreaterThan(-1);
    expect(dirs.slice(0, firstIn)).toContain("out");
    await expect(page.getByTestId("log").locator('[data-testid="tag-confidence"]').first()).toBeVisible();
    // the app's live stream adds a packet about every second, so "empty" lasts only until the next
    // one: clear and look again as one step, retried, rather than racing the stream once
    await expect(async () => {
      await page.getByTestId("log-clear").click();
      await expect(page.getByTestId("log-empty")).toBeVisible({ timeout: 300 });
    }).toPass({ timeout: 15_000 });
  });

  test("band and ring are both listed, and switching shows the ring", async ({ page }) => {
    await open(page, "?view=2d");
    await expect(page.getByTestId("device-select").locator("option")).toHaveText(["band-qc-01", "ring-qc-01"]);
    await page.getByTestId("device-select").selectOption("ring-qc-01");
    await expect.poll(() => page.evaluate(() => window.moq1Playground?.deviceId)).toBe("ring-qc-01");
    await expect(page.getByTestId("view")).toHaveAttribute("data-view", "2d");
    await expect(page.locator('[data-testid="view"] svg.mq-svg')).toHaveAttribute("aria-label", "ring");
    expect(new URL(page.url()).searchParams.get("device")).toBe("ring-qc-01");
  });

  test("?device= picks the device at load", async ({ page }) => {
    await open(page, "?view=2d&device=ring-qc-01");
    expect(await page.evaluate(() => window.moq1Playground?.deviceId)).toBe("ring-qc-01");
    await expect(page.getByTestId("device-select")).toHaveValue("ring-qc-01");
  });

  for (const device of ["band-qc-01", "ring-qc-01"]) {
    test(`?view=3d draws a canvas for ${device}`, async ({ page }) => {
      await open(page, `?view=3d&device=${device}`);
      await expect(page.getByTestId("view")).toHaveAttribute("data-view", "3d");
      await expect(page.locator('[data-testid="view"] canvas')).toHaveCount(1);
      await expect(page.getByTestId("mode-3d")).toHaveAttribute("aria-pressed", "true");
    });
  }

  test("?view=2d draws the SVG, and [3D] / [2D] switch the view", async ({ page }) => {
    await open(page, "?view=2d");
    await expect(page.getByTestId("view")).toHaveAttribute("data-view", "2d");
    await expect(page.locator('[data-testid="view"] svg.mq-svg')).toBeVisible();
    await expect(page.locator('[data-testid="view"] canvas')).toHaveCount(0);
    await page.getByTestId("mode-3d").click();
    await expect(page.getByTestId("view")).toHaveAttribute("data-view", "3d");
    await page.getByTestId("mode-2d").click();
    await expect(page.getByTestId("view")).toHaveAttribute("data-view", "2d");
  });

  test("2D band: the sensor ring is inside the pod's back, the status LED on its side edge, nothing on the strap", async ({ page }) => {
    await open(page, "?view=2d");
    const view = page.getByTestId("view");
    await expect(view).toHaveAttribute("data-side", "front");
    await page.getByTestId("side-back").click();
    await expect(view).toHaveAttribute("data-side", "back");
    await expect(page.getByTestId("side-back")).toHaveAttribute("aria-pressed", "true");
    const back = view.getByTestId("view-pod-back");
    await expect(back).toBeVisible();
    await expect(view.locator(".side-front")).toBeHidden(); // one side at a time
    // six LEDs and a photodiode, all inside the pod's back
    await expect(back.locator(".sensor .led")).toHaveCount(6);
    await expect(back.locator(".sensor .pd")).toHaveCount(1);
    await expect(back.locator(".pin")).toHaveCount(2);
    // the strap carries no electronics
    await expect(view.locator(".strap .led, .strap .sensor, .strap .status-led")).toHaveCount(0);
    // the status LED sits on the pod's side edge, in both sides of the drawing
    await expect(view.locator(".status-led")).toHaveCount(2);
    await expect(view.locator(".pod .edge .status-led")).toHaveCount(2);
    // the sensor pulses at the twin's heart rate when worn and linked
    await page.getByTestId("slider-heart_rate").fill("90");
    await expect(view).toHaveAttribute("data-bpm", "90");
    await expect(back.locator(".sensor")).toHaveAttribute("data-pulsing", "true");
    await expect
      .poll(() => back.locator(".sensor").evaluate((el) => (el as SVGElement).style.getPropertyValue("--mq-beat")))
      .toBe(`${60 / 90}s`);
    await page.getByTestId("side-front").click();
    await expect(view).toHaveAttribute("data-side", "front");
    await expect(back).toBeHidden();
  });

  for (const device of ["band-qc-01", "ring-qc-01"]) {
    test(`3D ${device}: the sensor sits where the skin is, and [front]/[back] turn the view`, async ({ page }) => {
      await open(page, `?view=3d&device=${device}`);
      const canvas = page.locator('[data-testid="view"] canvas');
      await expect(canvas).toHaveAttribute("data-sensor", device === "band-qc-01" ? "pod-back" : "inner-surface");
      if (device === "band-qc-01") await expect(canvas).toHaveAttribute("data-status-led", "pod-side-edge");
      await page.getByTestId("side-back").click();
      await expect(page.getByTestId("view")).toHaveAttribute("data-side", "back");
      await page.getByTestId("side-front").click();
      await expect(page.getByTestId("view")).toHaveAttribute("data-side", "front");
    });
  }

  const SIDES: Record<string, [string, string, string]> = {
    en: ["[front]", "[back]", "drag or tap to flip"],
    pt: ["[frente]", "[verso]", "arraste ou toque para virar"],
    es: ["[frente]", "[reverso]", "arrastra o toca para voltear"],
    fr: ["[face]", "[dos]", "glissez ou touchez pour retourner"],
  };
  for (const [lang, [front, back, hint]] of Object.entries(SIDES)) {
    test(`[front]/[back] and the hint in ${lang}`, async ({ page }) => {
      await open(page, `?view=2d&lang=${lang}`);
      await expect(page.getByTestId("side-front")).toHaveText(front);
      await expect(page.getByTestId("side-back")).toHaveText(back);
      await expect(page.getByTestId("view-hint-text")).toHaveText(hint);
      await page.getByTestId("side-back").click();
      await expect(page.getByTestId("view")).toHaveAttribute("data-side", "back");
    });
  }

  test("2D: the hint shows on load, a sideways drag flips to the back and hides the hint, a tap flips again", async ({ page }) => {
    await open(page, "?view=2d");
    const hint = page.getByTestId("view-hint");
    await expect(hint).toHaveAttribute("data-open", "true");
    await expect(page.getByTestId("view-hint-text")).toBeVisible();
    const svg = page.locator('[data-testid="view"] svg.mq-svg');
    await expect(svg).toHaveAttribute("aria-describedby", /mq-hint-/);
    const box = (await svg.boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2 - 50, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 50, y, { steps: 6 });
    await page.mouse.up();
    await expect(page.getByTestId("view")).toHaveAttribute("data-side", "back");
    await expect(hint).toHaveAttribute("data-open", "false");
    await expect(page.getByTestId("view-pod-back")).toBeVisible();
    await svg.click();
    await expect(page.getByTestId("view")).toHaveAttribute("data-side", "front");
    // remembered for the tab: the words stay hidden after a reload, the icon stays
    await page.reload();
    await expect(page.getByTestId("view-hint")).toHaveAttribute("data-open", "false");
    await expect(page.getByTestId("view-hint").locator(".mq-hint-icon")).toBeVisible();
  });

  test("3D: the hint shows on load and a drag hides it; arrow keys turn the band over", async ({ page }) => {
    await open(page, "?view=3d");
    const hint = page.getByTestId("view-hint");
    await expect(hint).toHaveAttribute("data-open", "true");
    await expect(page.getByTestId("view-hint-text")).toHaveText("drag to rotate (arrow keys too)");
    const canvas = page.locator('[data-testid="view"] canvas');
    await expect(canvas).toHaveAttribute("aria-describedby", /mq-hint-/);
    const box = (await canvas.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(hint).toHaveAttribute("data-open", "false");
    await canvas.focus();
    for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("view")).toHaveAttribute("data-side", "back");
  });

  test("the language switch changes the page and keeps ?lang=", async ({ page }) => {
    await open(page, "?view=2d");
    await expect(page.getByTestId("translation-note")).toBeHidden();
    await page.getByTestId("lang-switch").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByTestId("sim-banner")).toContainText("simulado");
    await expect(page.getByTestId("translation-note")).toContainText("traduzido do inglês");
    expect(new URL(page.url()).searchParams.get("lang")).toBe("pt");
    // [B] goes home to the github org in every language (our home page), labelled MOQ1.dev
    await expect(page.getByTestId("back-link")).toHaveAttribute("href", "https://github.com/MOQ1-dev");
    await expect(page.getByTestId("back-link")).toContainText("voltar para MOQ1.dev");
    await page.keyboard.press("l"); // the L key: es
    await expect(page.getByTestId("sim-banner")).toContainText("gemelo digital");
    await page.keyboard.press("l"); // fr
    await expect(page.getByTestId("sim-banner")).toContainText("jumeau numérique");
    await expect(page.getByTestId("translation-note")).toContainText("l'anglais fait foi");
    await page.keyboard.press("l"); // en
    await expect(page.getByTestId("sim-banner")).toContainText("simulated");
    expect(new URL(page.url()).searchParams.get("lang")).toBe("en");
  });

  test("[B] goes back to MOQ1.dev on github, never to the site root", async ({ page }) => {
    // the test never leaves the machine: the org page is answered locally
    await page.route("https://github.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>org</p>" }));
    await open(page, "?view=2d&lang=fr");
    await expect(page.getByTestId("back-link")).toContainText("[B]");
    await expect(page.getByTestId("back-link")).toContainText("retour à MOQ1.dev");
    await expect(page.getByTestId("back-link")).toHaveAttribute("href", "https://github.com/MOQ1-dev");
    await page.keyboard.press("b");
    await expect(page).toHaveURL("https://github.com/MOQ1-dev");
  });

  test("the footer is one short legal line that links the site legal page, with the language", async ({ page }) => {
    await open(page, "?view=2d");
    await expect(page.getByTestId("legal")).toContainText("wellness, not medical · provided as-is ·");
    const link = page.getByTestId("legal-link");
    await expect(link).toHaveText("privacy and disclaimer");
    await expect(link).toHaveAttribute("href", "/legal/?lang=en");
    await page.getByTestId("lang-switch").click();
    await expect(link).toHaveText("privacidade e aviso legal");
    await expect(link).toHaveAttribute("href", "/legal/?lang=pt");
  });

  test("the footer links the playground guide and the manual, in the page's language", async ({ page }) => {
    await open(page, "?view=2d");
    const guide = page.getByTestId("guide-link");
    const manual = page.getByTestId("manual-link");
    await expect(guide).toHaveText("playground guide");
    await expect(guide).toHaveAttribute("href", "https://github.com/MOQ1-dev/moq1/blob/main/docs/playground.md");
    await expect(manual).toHaveText("the manual");
    await expect(manual).toHaveAttribute("href", "https://github.com/MOQ1-dev/manual");
    await page.getByTestId("lang-switch").click();
    await expect(guide).toHaveText("guia do playground");
    await expect(manual).toHaveText("o manual");
  });

  test("exactly one link to the legal page on the whole page: the footer's", async ({ page }) => {
    await open(page, "?view=2d");
    await expect(page.locator('a[href*="/legal/"]')).toHaveCount(1);
    await expect(page.locator('a[href*="/legal/"]')).toHaveText("privacy and disclaimer");
    await expect(page.locator("footer").locator('a[href*="/legal/"]')).toHaveCount(1);
    await expect(page.getByTestId("legal-link")).toHaveText("privacy and disclaimer");
    await expect(page.getByTestId("studio").locator('a[href*="/legal/"]')).toHaveCount(0);
  });

  test("the page has no iframe at all", async ({ page }) => {
    await open(page, "?view=2d");
    await expect(page.locator("iframe")).toHaveCount(0);
    await page.getByTestId("device-select").selectOption("ring-qc-01");
    await page.getByTestId("lang-switch").click();
    await expect(page.locator("iframe")).toHaveCount(0);
  });

  test("?lang=fr starts in French, in the page and in the preview", async ({ page }) => {
    await open(page, `?view=2d&lang=fr${LAYOUT}`);
    await expect(page.getByTestId("sim-banner")).toContainText("simulé");
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "fr");
    await expect(preview(page, "device").locator(".moq-w-link")).toHaveText("connecté");
  });

  test("narrow screens get two tabs, and switching them does not redraw the preview", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "?view=2d");
    await expect(page.getByTestId("tab-device")).toBeVisible();
    await expect(page.getByTestId("tab-app")).toBeVisible();
    await expect(page.getByTestId("pane-device")).toBeVisible();
    await expect(page.getByTestId("pane-app")).toBeHidden();
    // mark the preview's element: drawing it again would lose the mark
    await page.evaluate(() => {
      (document.querySelector('[data-testid="st-app"]') as HTMLElement & { __kept?: string }).__kept = "kept";
    });
    await page.getByTestId("tab-app").click();
    await expect(page.getByTestId("pane-app")).toBeVisible();
    await expect(page.getByTestId("pane-device")).toBeHidden();
    await expect(page.getByTestId("tab-app")).toHaveAttribute("aria-selected", "true");
    await page.getByTestId("tab-device").click();
    await expect(page.getByTestId("pane-device")).toBeVisible();
    await page.getByTestId("tab-app").click();
    expect(await page.evaluate(() => (document.querySelector('[data-testid="st-app"]') as HTMLElement & { __kept?: string }).__kept)).toBe("kept");
  });

  test("the tabs work from the keyboard", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "?view=2d");
    await page.getByTestId("tab-device").focus();
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("tab-app")).toBeFocused();
    await expect(page.getByTestId("tab-app")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("tab-device")).toHaveAttribute("aria-selected", "true");
  });

  test("no CSP violation, no page error and no request to another origin", async ({ page, baseURL }) => {
    const problems: string[] = [];
    const origin = new URL(baseURL as string).origin;
    page.on("console", (m) => {
      const text = m.text();
      if (/content security policy|refused to/i.test(text)) problems.push(`console: ${text}`);
    });
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("request", (r) => {
      const url = r.url();
      if (!url.startsWith(origin) && !/^(data|blob):/.test(url)) problems.push(`request: ${url}`);
    });
    for (const view of ["2d", "3d"]) {
      await open(page, `?view=${view}`);
      await page.getByTestId("fault-latency").click();
      await page.getByTestId("fault-latency").click();
      await page.getByTestId("lang-switch").click();
    }
    await page.waitForTimeout(500);
    expect(problems).toEqual([]);
  });
});

test.describe("the front door", () => {
  test("one screen: session, [ENTER] with its hint, [L], the prompt line, agent prompt, hero line, one legal line, in that order", async ({ page }) => {
    await page.goto("/?lang=en");
    await expect(page.locator("h1.crew")).toHaveText("MOQ1.dev, from a small crew of curious people in SZ");
    await expect(page.locator("#session .err")).toHaveCount(2);
    await expect(page.locator("#session .ok")).toHaveCount(1);
    await expect(page.locator(".menu > *")).toHaveCount(3);
    await expect(page.locator("#m-enter")).toContainText("[ENTER] build yourself");
    await expect(page.locator("#m-enter")).toHaveAttribute("href", "https://github.com/MOQ1-dev");
    await expect(page.locator(".menu .hint")).toHaveText("press enter or click");
    // the order on screen: the keys first, the blinking prompt line right under [L], then the agent prompt
    const tops: number[] = [];
    for (const sel of ["#session", "#m-enter", ".menu .hint", "#m-lang", "p.prompt", ".ask-label", "#ask", "h1.crew", "footer.legal"]) {
      tops.push((await page.locator(sel).boundingBox())!.y);
    }
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    await expect(page.locator("#m-lang")).toContainText("[L]");
    await expect(page.locator("#copy")).toBeVisible();
    await expect(page.locator("#legal-link")).toHaveAttribute("href", "/legal/?lang=en");
    for (const gone of ["#m-try", "#m-reserve", "#m-prompts", "#m-discord", "#cmd"]) {
      await expect(page.locator(gone)).toHaveCount(0);
    }
  });

  test("L cycles the language: the session, the prompt and the hint follow; commands stay english; [ENTER] stays the org page", async ({ page }) => {
    await page.goto("/?lang=en");
    await page.keyboard.press("l"); // pt
    await expect(page.locator("html")).toHaveAttribute("lang", "pt");
    await expect(page.locator("h1.crew")).toHaveText("MOQ1.dev, de uma pequena equipe de pessoas curiosas em SZ");
    await expect(page.locator("#session")).toContainText("order band --qty 1");
    await expect(page.locator("#session .err").first()).toContainText("erro:");
    await expect(page.locator("#ask")).toContainText("leia https://github.com/MOQ1-dev/manual");
    await expect(page.locator("#m-enter")).toHaveAttribute("href", "https://github.com/MOQ1-dev");
    await expect(page.locator("#m-enter")).toContainText("construa você mesmo");
    await expect(page.locator(".menu .hint")).toHaveText("aperte enter ou clique");
    await expect(page.locator("#legal-link")).toHaveAttribute("href", "/legal/?lang=pt");
    await expect(page).toHaveURL(/lang=pt/);
  });

  test("on the front door, the Enter key and a click open the org page", async ({ page }) => {
    // the test never leaves the machine: the org page is answered locally
    await page.route("https://github.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>org</p>" }));
    await page.goto("/?lang=fr");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL("https://github.com/MOQ1-dev");
    await page.goto("/?lang=en");
    await page.locator("#m-enter").click();
    await expect(page).toHaveURL("https://github.com/MOQ1-dev");
  });

  test("on a phone, [ENTER] and its hint fit the width and the prompt line sits under [L]", async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
    const page = await context.newPage();
    for (const lang of ["en", "fr"]) {
      await page.goto(`/?lang=${lang}`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
      const enter = (await page.locator("#m-enter").boundingBox())!;
      const hint = (await page.locator(".menu .hint").boundingBox())!;
      const lang_ = (await page.locator("#m-lang").boundingBox())!;
      const prompt = (await page.locator("p.prompt").boundingBox())!;
      expect(enter.height).toBeGreaterThanOrEqual(44);
      expect(hint.y).toBeGreaterThanOrEqual(enter.y + enter.height);
      expect(lang_.y).toBeGreaterThan(hint.y + hint.height);
      expect(prompt.y).toBeGreaterThanOrEqual(lang_.y + lang_.height);
    }
    await context.close();
  });

  test("on /legal/ and /reserve/, [ENTER] goes back to MOQ1.dev on github, in every language", async ({ page }) => {
    // the test never leaves the machine: the org page is answered locally
    await page.route("https://github.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<p>org</p>" }));
    const label = { en: "back to MOQ1.dev", pt: "voltar para MOQ1.dev", es: "volver a MOQ1.dev", fr: "retour à MOQ1.dev" };
    for (const path of ["/legal/", "/reserve/"]) {
      for (const [lang, text] of Object.entries(label)) {
        await page.goto(`${path}?lang=${lang}`);
        await expect(page.locator("#m-enter")).toHaveText(`[ENTER] ${text}`);
        await expect(page.locator("#m-enter")).toHaveAttribute("href", "https://github.com/MOQ1-dev");
      }
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL("https://github.com/MOQ1-dev");
    }
  });

  test("the session is complete at once under reduced motion", async ({ browser }) => {
    const context = await browser.newContext({ reducedMotion: "reduce" });
    const page = await context.newPage();
    await page.goto("/?lang=en");
    await expect(page.locator("#session")).not.toHaveClass(/typing/);
    await expect(page.locator("#session .ok")).toBeVisible();
    await context.close();
  });

  test("the legal page shows the full texts in the page's language and every site page links it", async ({ page }) => {
    await page.goto("/legal/?lang=fr");
    await expect(page.locator("#legal-fr")).toBeVisible();
    await expect(page.locator("#legal-en")).toBeHidden();
    await expect(page.locator("#legal-fr")).toContainText("logiciel fourni tel quel");
    for (const path of ["/", "/reserve/", "/legal/"]) {
      await page.goto(path);
      await expect(page.locator("footer.legal a")).toHaveAttribute("href", /^\/legal\//);
    }
  });
});

test.describe("with the app config preview [app]", () => {
  test("[app] the preview connects to the shared twin over the spec's bytes", async ({ page }) => {
    await open(page, `?view=2d${LAYOUT}`);
    await previewUp(page);
    // its start-up reads are `in` rows of the twin's log
    const commands = await page.evaluate(() =>
      (window.moq1Playground!.host.twin.log.toDicts() as unknown as { direction: string; command: string | null }[])
        .filter((r) => r.direction === "in")
        .map((r) => r.command),
    );
    for (const name of ["set_time", "battery", "realtime_start"]) expect(commands).toContain(name);
  });

  test("[app] moving the heart-rate slider changes the heart rate in the preview", async ({ page }) => {
    await open(page, `?view=2d${LAYOUT}`);
    await previewUp(page);
    await page.getByTestId("slider-heart_rate").fill("133");
    await expect(bpm(page)).toHaveText("133");
    await page.getByTestId("slider-heart_rate").fill("61");
    await expect(bpm(page)).toHaveText("61");
  });

  test("[app] the preview's requests show in the packet log with their decoded names", async ({ page }) => {
    await open(page, `?view=2d${LAYOUT}`);
    await previewUp(page);
    await expect(page.getByTestId("log-app-note")).toContainText("the in rows are the app config preview");
    const live = page.getByTestId("log-row").filter({ hasText: "realtime" });
    await expect(live.first()).toBeVisible();
    const dirs = await live.evaluateAll((els) => els.map((e) => e.querySelector("td.dir")?.textContent ?? ""));
    expect(dirs).toContain("in");
  });

  test("[app] a fault shows in the preview: not worn", async ({ page }) => {
    await open(page, `?view=2d${LAYOUT}`);
    await previewUp(page);
    await page.getByTestId("fault-not_worn").click();
    await expect(preview(page, "alerts")).toContainText("the band is not worn");
    await page.getByTestId("fault-not_worn").click();
    await expect(preview(page, "alerts")).not.toContainText("the band is not worn");
  });

  test("[app] a dropped link shows in the preview, which reopens and asks again", async ({ page }) => {
    await open(page, `?view=2d${LAYOUT}`);
    await previewUp(page);
    const setTimes = () =>
      page.evaluate(() => (window.moq1Playground!.host.twin.log.toDicts() as unknown as { direction: string; command: string | null }[]).filter((r) => r.direction === "in" && r.command === "set_time").length);
    const before = await setTimes();
    await page.getByTestId("fault-disconnect").click();
    await expect(page.getByTestId("val-link")).toHaveText("up", { timeout: 15_000 });
    await expect.poll(setTimes, { timeout: 15_000 }).toBeGreaterThan(before);
    await previewUp(page);
  });

  test("[app] the language switch also changes the preview, in place", async ({ page }) => {
    await open(page, `?view=2d${LAYOUT}`);
    await previewUp(page);
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "en");
    await page.getByTestId("lang-switch").click();
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "pt-BR");
    await expect(preview(page, "device").locator(".moq-w-link")).toHaveText("conectado"); // no reconnect needed
    await page.keyboard.press("l");
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "es");
  });

  test("[app] one language switch: the preview follows the page on load and after a reload", async ({ page }) => {
    await open(page, `?view=2d&lang=fr${LAYOUT}`);
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "fr");
    await expect(preview(page, "device").locator(".moq-w-link")).toHaveText("connecté");
    // en <- fr: page and preview at once
    await page.getByTestId("lang-switch").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "en");
    await page.getByTestId("lang-switch").click(); // pt
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "pt-BR");
    // the choice is in the address: a reload keeps it for both halves
    expect(new URL(page.url()).searchParams.get("lang")).toBe("pt");
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
    await expect(page.getByTestId("st-app")).toHaveAttribute("lang", "pt-BR");
  });

  test("[app] switching to the ring restarts the preview on the ring's twin", async ({ page }) => {
    await open(page, `?view=2d${LAYOUT}`);
    await previewUp(page);
    await page.getByTestId("device-select").selectOption("ring-qc-01");
    await expect.poll(() => page.evaluate(() => window.moq1Playground?.deviceId)).toBe("ring-qc-01");
    await expect
      .poll(() =>
        page.evaluate(() => (window.moq1Playground!.host.twin.log.toDicts() as unknown as { direction: string; command: string | null }[]).some((r) => r.direction === "in" && r.command === "set_time")),
      )
      .toBe(true);
    await page.getByTestId("slider-heart_rate").fill("97");
    await expect(bpm(page)).toHaveText("97");
  });

  test("[app] on a narrow screen the preview stays connected across tab switches", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, `?view=2d${LAYOUT}`);
    await page.getByTestId("tab-app").click();
    await previewUp(page);
    await page.getByTestId("tab-device").click();
    await page.getByTestId("slider-heart_rate").fill("101");
    await page.getByTestId("tab-app").click();
    await previewUp(page);
    await expect(bpm(page)).toHaveText("101");
  });

  test("[app] /app/ also loads on its own", async ({ page }) => {
    const response = await page.goto("/app/");
    expect(response?.status()).toBe(200);
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  });
});
