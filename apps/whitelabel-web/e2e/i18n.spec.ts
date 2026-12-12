// The UI in four languages against the real twin: `?lang=` picks the language at load, the switcher
// changes it in place (no reload, no reconnect) and writes `?lang=` into the address, banners and
// the English-wins line are translated, a running workout carries on, and the phone-width layout
// still fits.

import { expect, test, type Page } from "@playwright/test";
import { fault, resetTwin, setField } from "./twin";

test.beforeEach(async ({ page }) => {
  await resetTwin();
  // the "connect real device" button shows only where web bluetooth exists; chromium on linux CI
  // has none, so give every page a stub (never called here) to check the button's words too
  await page.addInitScript(() => {
    const bluetooth = { requestDevice: async () => Promise.reject(Object.assign(new Error("NotFoundError"), { name: "NotFoundError" })) };
    Object.defineProperty(Navigator.prototype, "bluetooth", { configurable: true, get: () => bluetooth });
  });
});

test.afterEach(async () => {
  await resetTwin();
});

test("?lang=fr shows the interface in French, with the English-wins line", async ({ page }) => {
  await page.goto("/?lang=fr");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.getByTestId("mode-sim")).toHaveText("simulé");
  await expect(page.getByTestId("mode-ble")).toHaveText("connecter un appareil réel");
  await expect(page.getByTestId("link-status")).toHaveText("connecté");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("tab-workouts")).toHaveText("séances");
  await expect(page.getByTestId("tab-history")).toHaveText("historique");
  await expect(page.getByTestId("lang-switch")).toHaveText("FR");
  await expect(page.getByTestId("translation-note")).toHaveText("traduit de l’anglais ; en cas de différence, l’anglais fait foi.");
  await page.getByTestId("about").locator("summary").click();
  await expect(page.getByTestId("about")).toContainText("à propos de cette connexion");
  // data stays as it is: the device id and the confidence tags are not translated
  await expect(page.getByTestId("device-id")).toContainText("band-qc-01");
  await expect(page.getByTestId("capabilities")).toContainText(/oui \((verified|vendor-doc|community|unknown)\)/);
});

test("the footer legal line links the site's disclaimer and privacy text in each language", async ({ page }) => {
  const cases: [string, string][] = [
    ["en", "wellness, not medical · provided as-is"],
    ["pt", "bem-estar, não médico"],
    ["es", "bienestar, no médico"],
    ["fr", "bien-être, pas médical"],
  ];
  for (const [code, words] of cases) {
    await page.goto(`/?lang=${code}`);
    const line = page.getByTestId("footer-legal");
    await expect(line).toContainText(words);
    const disclaimer = page.getByTestId("footer-disclaimer");
    const privacy = page.getByTestId("footer-privacy");
    await expect(disclaimer).toHaveAttribute("href", `/legal/?lang=${code}#disclaimer-${code}`);
    await expect(privacy).toHaveAttribute("href", `/legal/?lang=${code}#privacy-${code}`);
    await expect(disclaimer).toHaveAttribute("target", "_blank");
    await expect(disclaimer).toHaveAttribute("rel", "noopener noreferrer");
  }
});

test("the switcher cycles EN, PT-BR, ES, FR in place and keeps ?lang= in the address", async ({ page }) => {
  const sockets: string[] = [];
  page.on("websocket", (ws) => sockets.push(ws.url()));
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("lang-switch")).toHaveText("EN");
  await expect(page.getByTestId("mode-sim")).toHaveText("simulated");
  await expect(page.getByTestId("translation-note")).toHaveCount(0); // English needs no note
  const opened = sockets.length;
  expect(opened).toBeGreaterThan(0);

  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("lang-switch")).toHaveText("PT-BR");
  await expect(page.locator("html")).toHaveAttribute("lang", "pt-BR");
  await expect(page.getByTestId("mode-sim")).toHaveText("simulada");
  await expect(page.getByTestId("link-status")).toHaveText("conectado");
  await expect(page.getByTestId("translation-note")).toContainText("traduzido do inglês");
  expect(new URL(page.url()).searchParams.get("lang")).toBe("pt");

  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("lang-switch")).toHaveText("ES");
  await expect(page.getByTestId("mode-ble")).toHaveText("conectar dispositivo real");
  expect(new URL(page.url()).searchParams.get("lang")).toBe("es");

  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("lang-switch")).toHaveText("FR");
  await expect(page.getByTestId("mode-ble")).toHaveText("connecter un appareil réel");

  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("lang-switch")).toHaveText("EN");
  await expect(page.getByTestId("mode-ble")).toHaveText("connect real device");
  await expect(page.getByTestId("translation-note")).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("lang")).toBe("en");

  // no reload and no new connection to the twin while switching
  expect(sockets.length).toBe(opened);
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
});

test("the switcher works from the keyboard", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.getByTestId("lang-switch").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("lang-switch")).toHaveText("PT-BR");
  await expect(page.getByTestId("lang-switch")).toBeFocused(); // focus survives the redraw
  await page.keyboard.press("Space");
  await expect(page.getByTestId("lang-switch")).toHaveText("ES");
});

test("banners are translated and change language in place", async ({ page }) => {
  await page.goto("/?lang=es&brand=not-an-example");
  await expect(page.getByTestId("banners")).toContainText("no es una de las marcas de ejemplo incluidas");
  await page.getByTestId("lang-switch").click(); // es -> fr
  await expect(page.getByTestId("banners")).toContainText("ne fait pas partie des marques d’exemple fournies");
  await expect(page.getByTestId("banners")).not.toContainText("marcas de ejemplo");
});

test("a running workout carries on when the language changes", async ({ page }) => {
  await page.goto("/?lang=fr");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.getByTestId("tab-workouts").click();
  await expect(page.getByTestId("workout-start")).toHaveText("démarrer la séance");
  await page.getByTestId("workout-start").click();
  await expect(page.getByTestId("workout-stop")).toHaveText("arrêter la séance");
  await setField("heart_rate", 150);
  await expect(page.getByTestId("workout-hr")).toHaveText("150");

  await page.getByTestId("lang-switch").click(); // fr -> en
  await expect(page.getByTestId("lang-switch")).toHaveText("EN");
  await expect(page.getByTestId("workout-stop")).toHaveText("stop workout");
  await expect(page.getByTestId("tab-workouts")).toHaveAttribute("aria-selected", "true");
  await setField("heart_rate", 160);
  await expect(page.getByTestId("workout-hr")).toHaveText("160");
  await expect(page.getByTestId("workout-zone")).toContainText("zone");
  await page.getByTestId("workout-stop").click();
  await expect(page.getByTestId("workout-summary")).toBeVisible();
});

/** Count what the app writes to the band: the frames of the twin's /ble socket that carry a write. */
function countWrites(page: Page): string[] {
  const writes: string[] = [];
  page.on("websocket", (ws) => {
    if (!ws.url().endsWith("/ble")) return;
    ws.on("framesent", (frame) => {
      const text = String(frame.payload);
      if (text.includes('"op":"write"')) writes.push(text);
    });
  });
  return writes;
}

test("a language switch sends nothing to the band: a measurement in progress carries on", async ({ page }) => {
  const writes = countWrites(page);
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await expect(page.getByTestId("module-live")).toBeVisible();
  // the Today screen reads the last days from the twin as it opens: let that finish, so that every
  // write counted below is one the language switch would have caused
  await expect(page.getByTestId("today-reread")).toBeVisible({ timeout: 30_000 });

  // not worn: the SpO2 measurement keeps running (no value arrives) until we say otherwise
  await fault("not_worn", true);
  await page.getByTestId("measure-spo2").click();
  await expect(page.getByTestId("measure-spo2")).toHaveText("measuring SpO2...");
  await expect(page.getByTestId("measure-spo2")).toBeDisabled();
  await expect(page.getByTestId("live-status")).toHaveText("measuring SpO2, keep still");
  await page.waitForTimeout(500); // let the start command and its answers settle
  const before = writes.length;
  expect(before).toBeGreaterThan(0);

  await page.getByTestId("lang-switch").click(); // en -> pt
  await expect(page.getByTestId("measure-spo2")).toHaveText("medindo SpO2...");
  await expect(page.getByTestId("measure-spo2")).toBeDisabled();
  await expect(page.getByTestId("live-status")).toHaveText("medindo SpO2, fique parado");
  await page.getByTestId("lang-switch").click(); // pt -> es
  await page.getByTestId("lang-switch").click(); // es -> fr
  await expect(page.getByTestId("measure-spo2")).toHaveText("mesure de SpO2...");
  await page.getByTestId("lang-switch").click(); // fr -> en
  await expect(page.getByTestId("measure-spo2")).toHaveText("measuring SpO2...");
  await page.waitForTimeout(500);
  expect(writes.length).toBe(before); // no stop, no start, nothing

  // the measurement is still the one in progress: a reading ends it
  await fault("not_worn", false);
  await expect(page.getByTestId("measure-spo2")).toHaveText("measure SpO2", { timeout: 20_000 });
  await expect(page.getByTestId("live-spo2")).not.toHaveText("--");
});

test("a language switch on Sleep does not read the sleep log again", async ({ page }) => {
  const writes = countWrites(page);
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.getByTestId("tab-sleep").click();
  await expect(page.getByTestId("sleep-night").first()).toBeVisible();
  await expect(page.getByTestId("sleep-refresh")).toBeEnabled();
  await page.waitForTimeout(500);
  const before = writes.length;

  await page.getByTestId("lang-switch").click(); // en -> pt
  await expect(page.getByTestId("sleep-refresh")).toHaveText("atualizar");
  await expect(page.getByTestId("sleep-status")).toHaveText(/noites?\.$/);
  await expect(page.getByTestId("sleep-night").first()).toBeVisible(); // the nights stay
  await page.getByTestId("lang-switch").click();
  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("sleep-refresh")).toHaveText("actualiser");
  await page.waitForTimeout(500);
  expect(writes.length).toBe(before);
});

test("About shows how the device was chosen in the current language", async ({ page }) => {
  await page.goto("/?lang=es");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.getByTestId("about").locator("summary").click();
  await expect(page.getByTestId("about")).toContainText("elegido por");
  await expect(page.getByTestId("about")).toContainText("indicado por el gemelo digital");
});

test("an embedding page can switch the language with a same-origin message", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
  await page.evaluate(() => window.postMessage({ type: "moq1:lang", lang: "es" }, location.origin));
  await expect(page.getByTestId("mode-sim")).toHaveText("simulada");
  await expect(page.getByTestId("lang-switch")).toHaveText("ES");
  // an unknown language or another type is ignored
  await page.evaluate(() => window.postMessage({ type: "moq1:lang", lang: "de" }, location.origin));
  await page.evaluate(() => window.postMessage({ type: "something-else", lang: "fr" }, location.origin));
  await expect(page.getByTestId("lang-switch")).toHaveText("ES");
});

test("it fits a 360 px wide phone in every language", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  for (const code of ["en", "pt", "es", "fr"]) {
    await page.goto(`/?lang=${code}`);
    await expect(page.getByTestId("link-status")).toHaveAttribute("data-state", "connected");
    await expect(page.getByTestId("lang-switch")).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, code).toBeLessThanOrEqual(0);
  }
});
