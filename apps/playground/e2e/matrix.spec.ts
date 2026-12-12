// The capability list: closed on load (the demo path never sees it), opened from the button under the
// device view, three groups from the generated capability data, band and ring differ, a device switch
// redraws, four languages, the close button gives focus back.

import { expect, test, type Page } from "@playwright/test";
import { CAPABILITIES, CAPABILITY_IDS, type DeviceId } from "../../../sdk/ts/src/index";

const open = async (page: Page, query = "device=band-qc-01") => {
  await page.goto(`/playground/?${query}`);
  await expect(page.getByTestId("device-select")).toBeVisible();
  await page.waitForFunction(() => Boolean((window as unknown as { moq1Playground?: unknown }).moq1Playground));
};

const statusOf = (device: DeviceId, id: (typeof CAPABILITY_IDS)[number]) => {
  const c = CAPABILITIES[device][id];
  return !c.available ? "absent" : c.confidence === "verified" ? "verified" : "to-check";
};

const expected = (device: DeviceId) => {
  const out = { verified: [] as string[], "to-check": [] as string[], absent: [] as string[] };
  for (const id of CAPABILITY_IDS) out[statusOf(device, id)].push(id);
  return out;
};

const openPanel = async (page: Page) => {
  await page.getByTestId("matrix-open").click();
  await expect(page.getByTestId("matrix")).toBeVisible();
};

test("closed on load: no panel, no capability-list chunk requested", async ({ page }) => {
  const chunks: string[] = [];
  page.on("request", (r) => {
    if (/\/matrix-[^/]*\.(js|css)$/.test(new URL(r.url()).pathname)) chunks.push(r.url());
  });
  await open(page);
  await expect(page.getByTestId("matrix-root")).toBeHidden();
  await expect(page.getByTestId("matrix")).toHaveCount(0);
  expect(chunks).toEqual([]);
});

test("band: every catalogue id is a row, in the group the spec says", async ({ page }) => {
  await open(page, "device=band-qc-01");
  await openPanel(page);
  const want = expected("band-qc-01");
  await expect(page.getByTestId("matrix-row")).toHaveCount(CAPABILITY_IDS.length);
  for (const status of ["verified", "to-check", "absent"] as const) {
    const rows = page.getByTestId(`matrix-group-${status}`).getByTestId("matrix-row");
    await expect(rows).toHaveCount(want[status].length);
    for (const id of want[status]) {
      const row = page.locator(`[data-testid="matrix-row"][data-cap="${id}"]`);
      await expect(row).toHaveAttribute("data-status", status);
      await expect(row.locator("code")).toHaveText(id);
    }
  }
  // the three groups are all drawn; what the spec says of live heart rate is what shows
  await expect(page.locator('[data-testid="matrix-row"][data-cap="live_heart_rate"]')).toHaveAttribute("data-status", statusOf("band-qc-01", "live_heart_rate"));
  await expect(page.getByTestId("matrix-summary")).toContainText(
    `${want.verified.length} checked · ${want["to-check"].length} to check · ${want.absent.length} not on this device`,
  );
});

test("a to-check row shows its confidence word as is", async ({ page }) => {
  await open(page, "device=band-qc-01");
  await openPanel(page);
  const id = expected("band-qc-01")["to-check"][0] as (typeof CAPABILITY_IDS)[number];
  const confidence = CAPABILITIES["band-qc-01"][id].confidence;
  await expect(page.locator(`[data-testid="matrix-row"][data-cap="${id}"]`).getByTestId("matrix-chip")).toHaveText(confidence);
});

test("estimates carry the tag and the disclaimer; battery does not", async ({ page }) => {
  await open(page, "device=band-qc-01");
  await openPanel(page);
  await expect(page.getByTestId("matrix-disclaimer")).toContainText("not a medical device");
  const spo2 = page.locator('[data-testid="matrix-row"][data-cap="live_spo2"]');
  await expect(spo2.getByTestId("matrix-tag-estimate")).toHaveText("estimate, not medical");
  await expect(page.locator('[data-testid="matrix-row"][data-cap="battery"]').getByTestId("matrix-tag-estimate")).toHaveCount(0);
});

test("ring and band differ, and switching the device redraws", async ({ page }) => {
  await open(page, "device=band-qc-01");
  await openPanel(page);
  const bandTemp = statusOf("band-qc-01", "temperature");
  const ringTemp = statusOf("ring-qc-01", "temperature");
  expect(bandTemp).not.toBe(ringTemp);
  const temp = page.locator('[data-testid="matrix-row"][data-cap="temperature"]');
  await expect(temp).toHaveAttribute("data-status", bandTemp);
  const bandSummary = await page.getByTestId("matrix-summary").textContent();
  await page.getByTestId("device-select").selectOption("ring-qc-01");
  await expect(page.getByTestId("matrix")).toBeVisible();
  await expect(temp).toHaveAttribute("data-status", ringTemp);
  await expect(page.getByTestId("matrix-spec-link")).toHaveAttribute("href", /\/devices\/ring\/ring-qc-01\/protocol\.md$/);
  await expect(page.getByTestId("matrix-summary")).not.toHaveText(bandSummary ?? "");
  const want = expected("ring-qc-01");
  await expect(page.getByTestId("matrix-group-absent").getByTestId("matrix-row")).toHaveCount(want.absent.length);
});

test("footer link goes to the public spec page of the device", async ({ page }) => {
  await open(page, "device=band-qc-01");
  await openPanel(page);
  await expect(page.getByTestId("matrix-spec-link")).toHaveAttribute(
    "href",
    "https://github.com/MOQ1-dev/moq1/blob/main/devices/band/band-qc-01/protocol.md",
  );
});

for (const [lang, group, tag] of [
  ["en", "checked on a real device", "estimate, not medical"],
  ["pt", "verificado em um dispositivo real", "estimativa, não médica"],
  ["es", "verificado en un dispositivo real", "estimación, no médica"],
  ["fr", "vérifié sur un appareil réel", "estimation, non médicale"],
] as const) {
  test(`words in ${lang}`, async ({ page }) => {
    await open(page, `device=band-qc-01&lang=${lang}`);
    await openPanel(page);
    await expect(page.getByTestId("matrix-group-verified")).toContainText(group);
    await expect(page.locator('[data-testid="matrix-row"][data-cap="live_spo2"]').getByTestId("matrix-tag-estimate")).toHaveText(tag);
    // ids and confidence words stay as the spec has them
    await expect(page.locator('[data-testid="matrix-row"][data-cap="live_spo2"] code')).toHaveText("live_spo2");
  });
}

test("the page's language switch reaches an open panel", async ({ page }) => {
  await open(page, "device=band-qc-01&lang=en");
  await openPanel(page);
  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("matrix-group-verified")).not.toContainText("checked on a real device");
  await expect(page.getByTestId("matrix")).toBeVisible();
});

test("no horizontal overflow on a phone, and touch targets are 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "device=band-qc-01");
  await openPanel(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const box = await page.getByTestId("matrix-close").boundingBox();
  expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
});

test("the close button closes it and focus goes back to the button that opened it", async ({ page }) => {
  await open(page);
  await openPanel(page);
  await page.getByTestId("matrix-close").click();
  await expect(page.getByTestId("matrix-root")).toBeHidden();
  await expect(page.getByTestId("matrix-open")).toBeFocused();
});
