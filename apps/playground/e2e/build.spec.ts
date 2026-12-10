// The studio's "start building" panel: download the layout as moq1.app.json, open a config file, copy
// the share link, save layouts in this browser, copy the agent prompt and the CLI command. Everything
// stays in the page: the checks also watch for a CSP violation or a request to another origin.
//
// The downloaded file is checked against schemas/moq1.app.schema.json by a small checker in this file
// (not by the studio's own validator), so the two are tested independently.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const SCHEMA = JSON.parse(
  fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../schemas/moq1.app.schema.json"), "utf8"),
);

/** The part of JSON schema the config schema uses: const, enum, anyOf, type, pattern, maxLength, items, ... */
function schemaErrors(s: Record<string, any>, v: unknown, at = "$"): string[] {
  const out: string[] = [];
  if ("const" in s && v !== s.const) out.push(`${at}: not ${s.const}`);
  if (s.enum && !s.enum.includes(v)) out.push(`${at}: not in enum`);
  if (s.anyOf && !s.anyOf.some((a: Record<string, any>) => schemaErrors(a, v, at).length === 0)) out.push(`${at}: no match`);
  if (s.type === "string") {
    if (typeof v !== "string") out.push(`${at}: not a string`);
    else {
      if (s.maxLength !== undefined && [...v].length > s.maxLength) out.push(`${at}: too long`);
      if (s.pattern && !new RegExp(s.pattern).test(v)) out.push(`${at}: pattern`);
    }
  }
  if (s.type === "null" && v !== null) out.push(`${at}: not null`);
  if (s.type === "array") {
    if (!Array.isArray(v)) out.push(`${at}: not an array`);
    else {
      if (s.uniqueItems && new Set(v).size !== v.length) out.push(`${at}: duplicates`);
      v.forEach((x, i) => out.push(...schemaErrors(s.items ?? {}, x, `${at}[${i}]`)));
    }
  }
  if (s.type === "object") {
    if (typeof v !== "object" || v === null || Array.isArray(v)) out.push(`${at}: not an object`);
    else {
      const o = v as Record<string, unknown>;
      for (const k of s.required ?? []) if (!(k in o)) out.push(`${at}.${k}: required`);
      for (const [k, x] of Object.entries(o)) {
        if (s.properties?.[k]) out.push(...schemaErrors(s.properties[k], x, `${at}.${k}`));
        else if (s.additionalProperties === false) out.push(`${at}.${k}: not allowed`);
      }
    }
  }
  return out;
}

const GYM = {
  schema: "moq1.app.v1",
  name: "",
  template: "gym",
  modules: ["hr", "workouts", "zones", "clients"],
  style: { theme: "night", brand: "#ea580c", accent: "#facc15", background: "gradient", font: "inter", corners: "sharp" },
  device: "band-qc-01",
  countries: [] as string[],
  platform: "web",
};

const url = (hash = "#studio&t=gym", lang = "en", device = "band-qc-01") => `/playground/?view=2d&lang=${lang}&device=${device}${hash}`;

async function ready(page: Page, to: string): Promise<void> {
  await page.goto(to);
  await expect(page.getByTestId("view")).toHaveAttribute("data-view", /^(2d|3d)$/);
  await expect.poll(() => page.evaluate(() => Boolean(window.moq1Playground))).toBe(true);
  await expect(page.getByTestId("studio")).toBeVisible();
}

async function openBuild(page: Page): Promise<void> {
  const start = page.getByTestId("st-start");
  if ((await start.getAttribute("aria-expanded")) !== "true") await start.click();
  await expect(page.getByTestId("st-build")).toBeVisible();
}

const file = (config: unknown, name = "moq1.app.json") => ({
  name,
  mimeType: "application/json",
  buffer: Buffer.from(typeof config === "string" ? config : JSON.stringify(config)),
});

async function downloadConfig(page: Page): Promise<{ text: string; name: string }> {
  const downloading = page.waitForEvent("download");
  await page.getByTestId("st-download").click();
  const d = await downloading;
  return { text: fs.readFileSync(await d.path(), "utf8"), name: d.suggestedFilename() };
}

const renderedModules = (page: Page) =>
  page.locator('[data-testid="st-modules"] > [data-module]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.module ?? ""));
const hashOf = (page: Page) => new URL(page.url()).hash;
const saved = (page: Page) => page.locator('[data-testid="st-saved"] li[data-id]');

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test.describe("start building", () => {
  test("a failed chunk load says so, resets the button, and the next press opens the panel", async ({ page }) => {
    await page.route(/\/build-[^/]*\.js(\?.*)?$/, (route) => route.abort());
    await ready(page, url());
    const start = page.getByTestId("st-start");
    await start.click();
    await expect(page.getByTestId("st-message")).toHaveText(/could not open the start building panel/);
    await expect(start).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("st-build")).toBeHidden();
    await page.unroute(/\/build-[^/]*\.js(\?.*)?$/);
    await start.click();
    await expect(page.getByTestId("st-build")).toBeVisible();
    await expect(start).toHaveAttribute("aria-expanded", "true");
  });

  test("opens a panel under the top bar, with aria-expanded; escape closes it and focus returns", async ({ page }) => {
    await ready(page, url());
    const start = page.getByTestId("st-start");
    await expect(start).not.toHaveAttribute("aria-disabled", /.*/);
    await expect(start).toHaveAttribute("aria-expanded", "false");
    await expect(page.getByTestId("st-build")).toBeHidden();
    await start.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("st-build")).toBeVisible();
    await expect(start).toHaveAttribute("aria-expanded", "true");
    for (const id of ["st-download", "st-open-config", "st-share", "st-save-name", "st-save", "st-saved", "st-prompt", "st-prompt-text", "st-cli", "st-cli-copy"]) {
      await expect(page.getByTestId(id), id).toBeVisible();
    }
    // escape from inside the panel closes it and puts focus back on the button
    await page.getByTestId("st-download").focus();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("st-build")).toBeHidden();
    await expect(start).toHaveAttribute("aria-expanded", "false");
    await expect(start).toBeFocused();
    // and from the button itself
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("st-build")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("st-build")).toBeHidden();
    await expect(start).toBeFocused();
    // the studio itself stays open
    await expect(page.getByTestId("studio")).toBeVisible();
  });

  test("download: moq1.app.json holds every key, in order, and passes the schema", async ({ page, baseURL }) => {
    const problems: string[] = [];
    const origin = new URL(baseURL as string).origin;
    page.on("console", (m) => {
      if (/content security policy|refused to/i.test(m.text())) problems.push(`console: ${m.text()}`);
    });
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
    page.on("request", (r) => {
      if (!r.url().startsWith(origin) && !/^(data|blob):/.test(r.url())) problems.push(`request: ${r.url()}`);
    });
    await ready(page, url());
    await openBuild(page);
    const { text, name } = await downloadConfig(page);
    expect(name).toBe("moq1.app.json");
    expect(text.endsWith("}\n")).toBe(true);
    expect(text.startsWith('{\n  "schema": "moq1.app.v1",\n  "name": "",\n  "template": "gym",')).toBe(true);
    expect(text).not.toContain("$schema");
    const config = JSON.parse(text);
    expect(config).toEqual(GYM);
    expect(Object.keys(config)).toEqual(Object.keys(GYM));
    expect(Object.keys(config.style)).toEqual(Object.keys(GYM.style));
    expect(schemaErrors(SCHEMA, config)).toEqual([]);
    await expect(page.getByTestId("st-message")).toContainText("moq1.app.json downloaded");

    // the file follows the choices: name, modules, colours, platform, countries and the device
    await page.getByTestId("st-mod-sleep").check();
    await page.getByTestId("st-tab-style").click();
    await page.getByTestId("st-name").fill("peak pulse");
    await page.getByTestId("st-theme-clear").check();
    await page.getByTestId("st-brand-reset").click();
    await page.getByTestId("st-platform-android").check();
    await page.getByTestId("st-country").selectOption("br");
    const next = JSON.parse((await downloadConfig(page)).text);
    expect(next).toEqual({
      ...GYM,
      name: "peak pulse",
      modules: ["hr", "workouts", "zones", "clients", "sleep"], // switched on last: at the end of the screen
      style: { ...GYM.style, theme: "clear", brand: null },
      countries: ["br"],
      platform: "android",
    });
    expect(schemaErrors(SCHEMA, next)).toEqual([]);
    await page.waitForTimeout(300);
    expect(problems).toEqual([]);
  });

  test("a link with every key explicit opens that state, and the download says the same", async ({ page }) => {
    const link =
      "#studio&t=gym&m=hr.steps&th=clear&brand=2f6fed&accent=0f9d8a&bg=tinted&font=system&corners=round&pf=ios&cc=br.pt&name=peak%20club";
    await ready(page, url(link));
    expect(await renderedModules(page)).toEqual(["hr", "steps"]);
    await expect(page.getByTestId("st-theme-clear")).toBeChecked();
    await expect(page.getByTestId("st-background-tinted")).toBeChecked();
    await expect(page.getByTestId("st-corners-round")).toBeChecked();
    await expect(page.getByTestId("st-platform-ios")).toBeChecked();
    await expect(page.getByTestId("st-font")).toHaveValue("system");
    await expect(page.getByTestId("st-brand")).toHaveValue("#2f6fed");
    await expect(page.getByTestId("st-country")).toHaveValue("br");
    await expect(page.getByTestId("st-name")).toHaveValue("peak club");
    await expect(page.getByTestId("st-app-name")).toHaveText("peak club");
    await openBuild(page);
    expect(JSON.parse((await downloadConfig(page)).text)).toEqual({
      schema: "moq1.app.v1",
      name: "peak club",
      template: "gym",
      modules: ["hr", "steps"],
      style: { theme: "clear", brand: "#2f6fed", accent: "#0f9d8a", background: "tinted", font: "system", corners: "round" },
      device: "band-qc-01",
      countries: ["br", "pt"],
      platform: "ios",
    });
  });

  test("open a config file: the studio shows it and the address follows", async ({ page }) => {
    await ready(page, url());
    await openBuild(page);
    const before = hashOf(page);
    const config = {
      schema: "moq1.app.v1",
      name: "night owl",
      template: "sleep",
      modules: ["hr", "sleep"],
      style: { theme: "clear", brand: "#112233", accent: null, background: "plain", font: "mono", corners: "round" },
      device: "band-qc-01",
      countries: ["br", "pt"],
      platform: "ios",
    };
    await page.getByTestId("st-open-config").setInputFiles(file(config));
    await expect(page.getByTestId("st-message")).toContainText("layout opened: moq1.app.json");
    await expect(page.getByTestId("studio")).toHaveAttribute("data-template", "sleep");
    await expect(page.getByTestId("st-app-name")).toHaveText("night owl");
    expect(await renderedModules(page)).toEqual(["hr", "sleep"]);
    await expect(page.getByTestId("st-theme-clear")).toBeChecked();
    await expect(page.getByTestId("st-font")).toHaveValue("mono");
    await expect(page.getByTestId("st-brand")).toHaveValue("#112233");
    await expect(page.getByTestId("st-platform-ios")).toBeChecked();
    await expect(page.getByTestId("st-country")).toHaveValue("br");
    await expect(page.getByTestId("st-also")).toContainText("portugal");
    await expect(page.getByTestId("st-switch-device")).toBeHidden();
    const hash = hashOf(page);
    expect(hash).not.toBe(before);
    expect(hash).toContain("t=sleep");
    expect(hash).toContain("cc=br.pt");
    expect(hash).toContain("pf=ios");
    expect(hash).toContain("name=night+owl");
    // the panel's own prompt and command follow
    await expect(page.getByTestId("st-prompt-text")).toHaveValue(/"template": "sleep"/);
    await expect(page.getByTestId("st-cli")).toHaveText(/--platform web$/); // the command always builds the web app
    await expect(page.getByTestId("st-cli-planned")).toBeVisible();
    // a minimal file is the whole template
    await page.getByTestId("st-open-config").setInputFiles(file({ schema: "moq1.app.v1", template: "gym", device: "band-qc-01", platform: "web" }));
    await expect(page.getByTestId("studio")).toHaveAttribute("data-template", "gym");
    expect(await renderedModules(page)).toEqual(["hr", "workouts", "zones", "clients"]);
    await expect(page.getByTestId("st-country")).toHaveValue("auto");
    expect(hashOf(page)).toBe("#studio&t=gym");
  });

  test("an invalid file shows an error and changes nothing", async ({ page }) => {
    await ready(page, url("#studio&t=gym&cc=fr"));
    await openBuild(page);
    const before = hashOf(page);
    const modules = await renderedModules(page);
    const bad: [string | object | Buffer, RegExp][] = [
      [{ schema: "moq1.app.v2", template: "gym", device: "band-qc-01", platform: "web" }, /not a valid moq1\.app\.json: \$\.schema/],
      [{ schema: "moq1.app.v1", template: "gym", device: "band-qc-01", platform: "web", extra: 1 }, /\$\.extra: not allowed/],
      [{ schema: "moq1.app.v1", template: "gym", device: "watch-zz-09", platform: "web" }, /\$\.device: unknown device/],
      [{ schema: "moq1.app.v1", template: "gym", device: "band-qc-01", platform: "web", modules: ["hr", "bp"] }, /\$\.modules\[1\]/],
      ["this is not json", /not valid JSON/],
      [Buffer.alloc(70 * 1024, 32), /bigger than 64 KB/],
    ];
    for (const [content, expected] of bad) {
      await page.getByTestId("st-open-config").setInputFiles(file(content instanceof Buffer ? content.toString() : content));
      await expect(page.getByTestId("st-message")).toHaveText(expected);
      expect(hashOf(page)).toBe(before);
      expect(await renderedModules(page)).toEqual(modules);
      await expect(page.getByTestId("st-switch-device")).toBeHidden();
    }
  });

  test("a config for the other device offers to switch, and the switch keeps the layout", async ({ page }) => {
    await ready(page, url());
    await openBuild(page);
    const config = { schema: "moq1.app.v1", name: "ring one", template: "calm", device: "ring-qc-01", platform: "web" };
    await page.getByTestId("st-open-config").setInputFiles(file(config));
    await expect(page.getByTestId("st-message")).toContainText("ring-qc-01");
    await expect(page.getByTestId("studio")).toHaveAttribute("data-template", "calm");
    const sw = page.getByTestId("st-switch-device");
    await expect(sw).toBeVisible();
    await expect(sw).toContainText("ring-qc-01");
    await sw.click();
    await page.waitForURL(/device=ring-qc-01/);
    await expect.poll(() => page.evaluate(() => window.moq1Playground?.deviceId)).toBe("ring-qc-01");
    await expect(page.getByTestId("studio")).toBeVisible();
    await expect(page.getByTestId("studio")).toHaveAttribute("data-template", "calm");
    await expect(page.getByTestId("st-app-name")).toHaveText("ring one");
    await openBuild(page);
    expect(JSON.parse((await downloadConfig(page)).text)).toMatchObject({ device: "ring-qc-01", template: "calm", name: "ring one" });
  });

  test("share link: copies the address that holds the layout, and the panel says nothing is stored", async ({ page }) => {
    await ready(page, url("#studio&t=gym&cc=br.pt"));
    await openBuild(page);
    await expect(page.getByTestId("st-build")).toContainText("MOQ1 stores nothing");
    await page.getByTestId("st-share").click();
    await expect(page.getByTestId("st-message")).toHaveText("link copied.");
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toBe(page.url());
    expect(copied).toContain("device=band-qc-01");
    expect(copied).toContain("#studio&t=gym&cc=br.pt");
  });

  test("agent prompt: in the page's language, nine steps in order, the config; it asks to answer in the builder's own language", async ({ page }) => {
    await ready(page, url("#studio&t=gym&cc=br.pt", "fr"));
    await openBuild(page);
    const box = page.getByTestId("st-prompt-text");
    await expect(box).toHaveJSProperty("readOnly", true);
    const text = await box.inputValue();
    expect(text.startsWith("tu m'aides à construire une app de bien-être sur MOQ1.")).toBe(true);
    // the order: clone and root, studio.md before building, save, validate, build and run (with --no-run and npm 10)
    const at = (s: string) => text.indexOf(s);
    expect(at("AGENTS.md")).toBeGreaterThan(-1);
    expect(at("https://github.com/MOQ1-dev/moq1")).toBeGreaterThan(-1);
    expect(at("docs/agents/studio.md")).toBeGreaterThan(at("https://github.com/MOQ1-dev/moq1"));
    expect(at("moq1.app.json à la racine du clone")).toBeGreaterThan(at("docs/agents/studio.md"));
    expect(at("uvx --from . moq1 app validate moq1.app.json")).toBeGreaterThan(at("à la racine du clone"));
    expect(at("uvx --from . moq1 app new --from moq1.app.json --platform web")).toBeGreaterThan(at("app validate"));
    expect(at("--no-run")).toBeGreaterThan(at("--platform web"));
    expect(at("npx --yes npm@10 ci")).toBeGreaterThan(at("--no-run"));
    expect(text).toContain("aperçu seulement");
    expect(text).toContain("bien-être uniquement");
    expect(text).toContain("réponds-moi dans ma langue");
    expect(text).not.toContain("Answer me");
    const fenced = /```json\n([\s\S]*?)\n```/.exec(text);
    expect(fenced).not.toBeNull();
    expect(JSON.parse((fenced as RegExpExecArray)[1] as string)).toEqual({ ...GYM, countries: ["br", "pt"] });
    expect(text).not.toContain("prévues");
    await page.getByTestId("st-prompt").click();
    await expect(page.getByTestId("st-message")).toContainText("prompt copié");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(text);

    // android generates the android app and reads its page; ios keeps the web command and says it is planned
    await page.getByTestId("st-platform-android").check();
    await expect(box).toHaveValue(/--platform android/);
    await expect(box).not.toHaveValue(/--platform web/);
    await expect(box).toHaveValue(/docs\/agents\/android\.md/);
    await expect(box).toHaveValue(/ce que seul moi peux faire/);
    await expect(box).not.toHaveValue(/prévue/);
    await expect(box).toHaveValue(/"platform": "android"/);
    await page.getByTestId("st-platform-ios").check();
    await expect(box).toHaveValue(/--platform web/);
    await expect(box).toHaveValue(/prévue/);
    await expect(box).toHaveValue(/"platform": "ios"/);

    for (const [lang, line] of [
      ["en", "answer me in my language"],
      ["pt", "responda na minha língua"],
      ["es", "respóndeme en mi idioma"],
    ] as const) {
      await ready(page, url("#studio&t=gym", lang));
      await openBuild(page);
      await expect(page.getByTestId("st-prompt-text")).toHaveValue(new RegExp(line));
    }
  });

  test("the CLI line builds the web app, or the android app, with a note for ios, and copies", async ({ page }) => {
    await ready(page, url());
    await openBuild(page);
    const cli = page.getByTestId("st-cli");
    const web = "uvx --from . moq1 app new --from moq1.app.json --platform web";
    const android = "uvx --from . moq1 app new --from moq1.app.json --platform android";
    await expect(cli).toHaveText(web);
    expect(await cli.evaluate((e) => e.tagName)).toBe("CODE");
    await expect(page.getByTestId("st-cli-planned")).toBeHidden();
    await page.getByTestId("st-platform-android").check();
    await expect(cli).toHaveText(android);
    await expect(page.getByTestId("st-cli-planned")).toBeHidden();
    await page.getByTestId("st-platform-ios").check();
    await expect(cli).toHaveText(web);
    await expect(page.getByTestId("st-cli-planned")).toHaveText("the ios app is planned; this builds the web app.");
    await page.getByTestId("st-platform-web").check();
    await expect(page.getByTestId("st-cli-planned")).toBeHidden();
    await page.getByTestId("st-platform-ios").check();
    await page.getByTestId("st-cli-copy").click();
    await expect(page.getByTestId("st-message")).toHaveText("command copied.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(web);
    // the file keeps the platform
    expect(JSON.parse((await downloadConfig(page)).text)).toMatchObject({ platform: "ios" });
  });

  test("the file and the saved layouts keep the screen order the builder set", async ({ page }) => {
    await ready(page, url());
    await openBuild(page);
    await page.getByTestId("st-up-clients").click();
    await page.getByTestId("st-up-clients").click();
    const config = JSON.parse((await downloadConfig(page)).text);
    expect(config.modules).toEqual(["hr", "clients", "workouts", "zones"]);
    expect(schemaErrors(SCHEMA, config)).toEqual([]);
    expect(hashOf(page)).toContain("m=hr.clients.workouts.zones");
    // the prompt carries the same order
    const prompt = await page.getByTestId("st-prompt-text").inputValue();
    expect(prompt.indexOf('"clients"')).toBeLessThan(prompt.indexOf('"workouts"'));
    // a config file in another order is opened in that order
    await page.getByTestId("st-open-config").setInputFiles(file({ ...GYM, modules: ["zones", "hr"] }));
    await expect.poll(() => renderedModules(page)).toEqual(["zones", "hr"]);
  });

  test("copy falls back to the text when the clipboard is refused", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) } });
    });
    await ready(page, url());
    await openBuild(page);
    await page.getByTestId("st-prompt").click();
    await expect(page.getByTestId("st-message")).toContainText("copy it by hand");
    await expect(page.getByTestId("st-prompt-text")).toBeFocused();
    await page.getByTestId("st-cli-copy").click();
    await expect(page.getByTestId("st-message")).toContainText("copy it by hand");
  });
});

test.describe("saved layouts", () => {
  test("save two, reload, the list survives; open one; delete one", async ({ page }) => {
    await ready(page, url());
    await openBuild(page);
    await expect(page.getByTestId("st-saved")).toContainText("nothing saved yet");
    await expect(page.getByTestId("st-save-name")).toHaveValue("gym and personal trainer");
    await expect(page.getByTestId("st-build")).toContainText("stay in this browser only");

    await page.getByTestId("st-save-name").fill("first layout");
    await page.getByTestId("st-save").click();
    await expect(page.getByTestId("st-message")).toHaveText("saved: first layout.");
    await page.getByTestId("st-mod-sleep").check();
    await page.getByTestId("st-save-name").fill("second layout");
    await page.getByTestId("st-save").click();
    await expect(saved(page)).toHaveCount(2);
    // newest first, each with a name and a date
    await expect(saved(page).nth(0).locator(".st-saved-name")).toHaveText("second layout");
    await expect(saved(page).nth(1).locator(".st-saved-name")).toHaveText("first layout");
    await expect(saved(page).nth(0).locator("small")).toHaveText(/\d/);

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("moq1.studio.layouts.v1") as string));
    expect(stored.v).toBe(1);
    expect(stored.items).toHaveLength(2);
    expect(stored.items[0]).toMatchObject({ name: "second layout" });
    expect(schemaErrors(SCHEMA, stored.items[0].config)).toEqual([]);
    expect(stored.items[0].config.modules).toContain("sleep");
    expect(stored.items[1].config.modules).not.toContain("sleep");

    await ready(page, url());
    await openBuild(page);
    await expect(saved(page)).toHaveCount(2);
    expect(await renderedModules(page)).not.toContain("sleep");
    await saved(page).nth(0).getByTestId("st-saved-open").click();
    await expect(page.getByTestId("st-message")).toHaveText("layout opened: second layout.");
    expect(await renderedModules(page)).toContain("sleep");
    expect(hashOf(page)).toContain("m=hr.workouts.zones.clients.sleep");
    await saved(page).nth(1).getByTestId("st-saved-open").click();
    expect(await renderedModules(page)).not.toContain("sleep");

    await saved(page).nth(0).getByTestId("st-saved-delete").click();
    await expect(page.getByTestId("st-message")).toHaveText("deleted: second layout.");
    await expect(saved(page)).toHaveCount(1);
    await expect(saved(page).nth(0).locator(".st-saved-name")).toHaveText("first layout");
    // focus moves to the delete button now at that place, and to the name box when the list is empty
    await expect(saved(page).nth(0).getByTestId("st-saved-delete")).toBeFocused();
    await ready(page, url());
    await openBuild(page);
    await expect(saved(page)).toHaveCount(1);
    await saved(page).nth(0).getByTestId("st-saved-delete").click();
    await expect(page.getByTestId("st-saved")).toContainText("nothing saved yet");
    await expect(page.getByTestId("st-save-name")).toBeFocused();
  });

  test("at most 20: the newest stay and the panel says the oldest was dropped", async ({ page }) => {
    await ready(page, url());
    await page.evaluate(() => {
      const config = { schema: "moq1.app.v1", template: "gym", device: "band-qc-01", platform: "web" };
      const items = Array.from({ length: 20 }, (_, i) => ({
        id: `seed${i}`,
        name: `seed ${i}`,
        savedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
        config,
      }));
      localStorage.setItem("moq1.studio.layouts.v1", JSON.stringify({ v: 1, items }));
    });
    await openBuild(page);
    await expect(saved(page)).toHaveCount(20);
    await page.getByTestId("st-save-name").fill("the new one");
    await page.getByTestId("st-save").click();
    await expect(page.getByTestId("st-message")).toContainText("only the newest 20 are kept");
    await expect(saved(page)).toHaveCount(20);
    await expect(saved(page).nth(0).locator(".st-saved-name")).toHaveText("the new one");
    await expect(page.getByTestId("st-saved")).not.toContainText("seed 0");
  });

  test("invalid stored items are skipped", async ({ page }) => {
    await ready(page, url());
    await page.evaluate(() => {
      const good = { schema: "moq1.app.v1", template: "gym", device: "band-qc-01", platform: "web" };
      const items = [
        { id: "a", name: "keeps", savedAt: new Date().toISOString(), config: good },
        { id: "b", name: "bad config", savedAt: new Date().toISOString(), config: { schema: "nope" } },
        { id: 3, name: "bad id", savedAt: new Date().toISOString(), config: good },
        null,
      ];
      localStorage.setItem("moq1.studio.layouts.v1", JSON.stringify({ v: 1, items }));
    });
    await openBuild(page);
    await expect(saved(page)).toHaveCount(1);
    await expect(saved(page).nth(0)).toContainText("keeps");
  });

  test("a browser that refuses storage: the panel says so and everything else works", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("denied", "SecurityError");
        },
      });
    });
    await ready(page, url());
    await openBuild(page);
    await expect(page.getByTestId("st-saved")).toContainText("does not let the page save");
    await page.getByTestId("st-save").click();
    await expect(page.getByTestId("st-message")).toContainText("does not let the page save (private window?)");
    // download and open still work
    expect(JSON.parse((await downloadConfig(page)).text)).toEqual(GYM);
    await page.getByTestId("st-open-config").setInputFiles(file({ schema: "moq1.app.v1", template: "sleep", device: "band-qc-01", platform: "web" }));
    await expect(page.getByTestId("studio")).toHaveAttribute("data-template", "sleep");
  });
});

test.describe("countries as a list", () => {
  test("cc=br.pt round-trips; the footer picker keeps the others; auto clears", async ({ page }) => {
    await ready(page, url("#studio&t=gym&cc=br.pt"));
    await expect(page.getByTestId("st-country")).toHaveValue("br");
    await expect(page.getByTestId("st-also")).toHaveText("also: portugal");
    // no privacy block on the screen: the list goes into the file, the rules apply silently
    await expect(page.getByTestId("st-regimes")).toHaveCount(0);
    await expect(page.getByTestId("st-formats")).toContainText("portuguese");
    await page.reload();
    await expect(page.getByTestId("st-country")).toHaveValue("br");
    await expect(page.getByTestId("st-also")).toHaveText("also: portugal");

    await page.getByTestId("st-country").selectOption("es");
    expect(hashOf(page)).toContain("cc=es.br.pt");
    await expect(page.getByTestId("st-also")).toHaveText(/^also: .*brazil.*portugal|^also: .*portugal.*brazil/);
    await page.getByTestId("st-country").selectOption("pt");
    expect(hashOf(page)).toContain("cc=pt.es.br");
    await page.getByTestId("st-country").selectOption("auto");
    expect(hashOf(page)).not.toContain("cc=");
    await expect(page.getByTestId("st-also")).toBeHidden();
    await expect(page.getByTestId("st-country")).toHaveValue("auto");
  });

  test("an old link with one country still works", async ({ page }) => {
    await ready(page, url("#studio&t=gym&cc=fr"));
    await expect(page.getByTestId("st-country")).toHaveValue("fr");
    await expect(page.getByTestId("st-also")).toBeHidden();
    await ready(page, url("#studio&t=gym&cc=atlantis.br"));
    await expect(page.getByTestId("st-country")).toHaveValue("br");
  });
});

test.describe("four languages", () => {
  const EN: Record<string, string> = {};

  test("the panel's words exist in english, pt, es and fr", async ({ page }) => {
    const ids = ["st-start", "st-download", "st-share", "st-save", "st-prompt", "st-cli-copy"];
    const words = async (lang: string) => {
      await ready(page, url("#studio&t=gym&cc=br.pt", lang));
      await openBuild(page);
      const out: Record<string, string> = {};
      for (const id of ids) out[id] = (await page.getByTestId(id).innerText()).trim();
      out.panel = await page.getByTestId("st-build").innerText();
      out.also = await page.getByTestId("st-also").innerText();
      return out;
    };
    Object.assign(EN, await words("en"));
    for (const lang of ["pt", "es", "fr"]) {
      const got = await words(lang);
      for (const id of ids) {
        expect(got[id], `${lang} ${id}`).toBeTruthy();
        expect(got[id], `${lang} ${id}`).not.toBe(EN[id]);
        expect(got[id], `${lang} ${id}`).not.toMatch(/\[missing/);
      }
      expect(got.panel, lang).not.toMatch(/\[missing/);
      expect(got.also, lang).toMatch(/^(também|también|aussi)\b/);
      await expect(page.getByTestId("st-build")).toContainText("moq1.app.json");
    }
  });

  test("messages are translated too: a bad file, a save", async ({ page }) => {
    for (const [lang, bad, ok] of [
      ["pt", "nada foi alterado", "salvo:"],
      ["es", "no se cambió nada", "guardado:"],
      ["fr", "rien n'a été modifié", "enregistré"],
    ] as const) {
      await ready(page, url("#studio&t=gym", lang));
      await openBuild(page);
      await page.getByTestId("st-open-config").setInputFiles(file({ nope: 1 }));
      await expect(page.getByTestId("st-message")).toContainText(bad);
      await page.getByTestId("st-save").click();
      await expect(page.getByTestId("st-message")).toContainText(ok);
      await expect(saved(page).first().locator("small")).toHaveText(/\d/);
      await page.evaluate(() => localStorage.clear());
    }
  });
});
