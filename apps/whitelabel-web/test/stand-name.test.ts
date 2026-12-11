import { PLATFORM_IDS, devicesOfCategory, type DeviceId, type PlatformId } from "@moq1/sdk";
import { describe, expect, it } from "vitest";
import { shownDeviceName } from "../src/device";

// Advertised names here are made up: a made-up prefix and the stand's 4-hex suffixes.

describe("the name shown for a real device", () => {
  it("is the friendly name from the stand name map", () => {
    expect(shownDeviceName({ name: "XX_AD96", category: "band" }, null)).toBe("moq1 band 1");
    expect(shownDeviceName({ name: "XX_b65a", category: "ring" }, null)).toBe("moq1 ring 1");
    expect(shownDeviceName({ name: "XX_35D2" }, null)).toBe("moq1 ring 2");
  });

  it("names an unlisted device by its category and suffix, never by its advertised name", () => {
    expect(shownDeviceName({ name: "XX_0f1e", category: "ring" }, null)).toBe("moq1 ring · 0F1E");
    expect(shownDeviceName({ name: "XX_0f1e" }, null)).toBe("moq1 device · 0F1E");
    // no category in the advertisement: the category of the device the app resolved
    const platform = PLATFORM_IDS[0] as PlatformId;
    const ring = devicesOfCategory(platform, "ring")[0] as DeviceId;
    expect(shownDeviceName({ name: "XX_0f1e" }, { kind: "device", deviceId: ring, platform, via: "picked" })).toBe(
      "moq1 ring · 0F1E",
    );
    expect(shownDeviceName({ name: "Speaker" }, null)).toBe("moq1 device");
  });

  it("is undefined while there is no name", () => {
    expect(shownDeviceName({}, null)).toBeUndefined();
  });
});
