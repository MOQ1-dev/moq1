import { BRAND_IDS } from "virtual:moq1-brands";
import { describe, expect, it } from "vitest";
import { brandUrl } from "../src/brand-picker";
import { computeBanners } from "../src/banners";
import { BRAND_ID_PATTERN } from "../src/brand";

describe("the example brand ids", () => {
  it("come from the build: the folders of integrations/ that hold a brand.json", () => {
    expect(BRAND_IDS.length).toBeGreaterThanOrEqual(3);
    for (const id of BRAND_IDS) expect(id).toMatch(BRAND_ID_PATTERN);
  });
});

describe("brandUrl", () => {
  const here = "https://moq1.dev/app/?twin=parent&device=d&lang=fr&embed=1";

  it("sets ?brand= and keeps every other parameter", () => {
    const url = new URL(brandUrl(here, "gym-chain"));
    expect(url.pathname).toBe("/app/");
    expect(Object.fromEntries(url.searchParams)).toEqual({ twin: "parent", device: "d", lang: "fr", embed: "1", brand: "gym-chain" });
  });

  it("removes ?brand= for the default brand", () => {
    const url = new URL(brandUrl("https://moq1.dev/app/?brand=gym-chain&lang=pt", ""));
    expect(Object.fromEntries(url.searchParams)).toEqual({ lang: "pt" });
  });

  it("never writes a value that is not a brand id", () => {
    expect(new URL(brandUrl(here, "../x")).searchParams.has("brand")).toBe(false);
  });
});

describe("banners of the in-browser twin", () => {
  it("always says the band is simulated when the twin runs in the browser", () => {
    expect(computeBanners({ simulatedInBrowser: true }).map((b) => b.id)).toEqual(["simulated"]);
    expect(computeBanners({}).map((b) => b.id)).toEqual([]);
  });

  it("explains a twin failure with its own text and a retry", () => {
    const [banner] = computeBanners({ transport: { status: "failed", attempt: 0, failure: "twin" } });
    expect(banner).toMatchObject({ id: "failed-twin", level: "error", retry: true });
  });
});
