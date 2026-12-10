import { describe, expect, it } from "vitest";
import { computeBanners, UNSUPPORTED_MESSAGE } from "../src/banners";
import { parseBrand } from "../src/brand";

const ids = (input: Parameters<typeof computeBanners>[0]) => computeBanners(input).map((b) => b.id);

describe("banners", () => {
  it("says what to do when the browser has no Web Bluetooth", () => {
    const [b] = computeBanners({ unsupported: true });
    expect(b?.text).toBe(UNSUPPORTED_MESSAGE);
    expect(b?.text).toContain("chrome");
    expect(b?.text).toContain("the twin works everywhere");
  });

  it("explains permission denied and a closed chooser differently", () => {
    const denied = computeBanners({ transport: { status: "failed", attempt: 0, failure: "denied" } })[0];
    const cancelled = computeBanners({ transport: { status: "failed", attempt: 0, failure: "cancelled" } })[0];
    expect(denied?.text).toMatch(/permission/i);
    expect(denied?.retry).toBe(false);
    expect(cancelled?.text).toMatch(/no device was chosen.*connect real device/);
    expect(cancelled?.retry).toBe(true);
  });

  it("shows the attempt count while reconnecting", () => {
    const [b] = computeBanners({ transport: { status: "reconnecting", attempt: 3 } });
    expect(b?.text).toContain("attempt 3");
  });

  it("warns about a low battery and a band that is not worn", () => {
    const list = computeBanners({
      transport: { status: "connected", attempt: 0 },
      conditions: { lowBattery: true, notWorn: true, battery: { level: 12, charging: false } },
    });
    expect(list.map((b) => b.id)).toEqual(["low-battery", "not-worn"]);
    expect(list[0]?.text).toContain("12%");
  });

  it("shows nothing when all is well", () => {
    expect(
      ids({
        transport: { status: "connected", attempt: 0 },
        conditions: { lowBattery: false, notWorn: false, battery: { level: 80, charging: false } },
      }),
    ).toEqual([]);
  });
});

describe("brand file", () => {
  it("falls back to defaults for missing or wrong parts", () => {
    const b = parseBrand({ name: 5, colors: { primary: "red", "bad key!": "x", n: 3 }, features: ["live", 4] });
    expect(b.name).toBe("wellness");
    expect(b.colors).toEqual({ primary: "red" });
    expect(b.features).toEqual(["live"]);
    expect(parseBrand(null).features.length).toBeGreaterThan(0);
  });
});
