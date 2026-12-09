// Helpers for tests that need the privacy state in a known place.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";

// The app's source is not imported (it pulls in a JSON file that Playwright's loader cannot read):
// the notice version is read from the one place it is written.
const CONSENT_SOURCE = path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/privacy/consent.ts");
const text = readFileSync(CONSENT_SOURCE, "utf8");
const found = (name: string): string => {
  const m = new RegExp(`export const ${name} = "([^"]+)"`).exec(text);
  if (!m?.[1]) throw new Error(`${name} not found in src/privacy/consent.ts`);
  return m[1];
};

export const NOTICE_VERSION = found("NOTICE_VERSION");
export const PRIVACY_KEY = found("PRIVACY_KEY");
const CONSENT_SCHEMA = found("CONSENT_SCHEMA");

/** The keys the app writes (see src/privacy/data.ts APP_STORAGE_KEYS). */
export const APP_KEYS = ["history.v1", "outbox.v1", "privacy.v1"];

/** Put a current consent record in localStorage before the page loads, so the first-run card does
 *  not show and, with `share`, the webhook may send. It is written on the first load of a tab only,
 *  so a reload keeps whatever the page did with it since (a delete, a withdrawal). */
export async function seedConsent(page: Page, options: { share?: boolean; region?: string } = {}): Promise<void> {
  const at = new Date().toISOString();
  const record = {
    schema: CONSENT_SCHEMA,
    noticeVersion: NOTICE_VERSION,
    acknowledgedAt: at,
    region: options.region ?? "unknown",
    scopes: { webhook: { granted: options.share === true, at } },
    log: [{ at, type: "acknowledged", noticeVersion: NOTICE_VERSION, region: options.region ?? "unknown" }],
  };
  await page.addInitScript(
    ({ key, value }) => {
      // first load of the tab only (the marker lives in sessionStorage, which a reload keeps)
      if (sessionStorage.getItem("e2e-consent-seeded")) return;
      sessionStorage.setItem("e2e-consent-seeded", "1");
      if (!localStorage.getItem(key)) localStorage.setItem(key, value);
    },
    { key: PRIVACY_KEY, value: JSON.stringify(record) },
  );
}
