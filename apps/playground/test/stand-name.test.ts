import { DEVICES, DEVICE_IDS, displayName } from "@moq1/sdk";
import { describe, expect, it } from "vitest";

// What the real-device panel shows for a connected device: the friendly name from the stand name
// map for the category of the chosen spec, never the advertised name (made-up prefix here).

describe("the name the real-device panel shows", () => {
  it("is the friendly name, by the category of the chosen device", () => {
    for (const id of DEVICE_IDS) {
      const category = DEVICES[id].category;
      expect(displayName("XX_0F1E", category)).toBe(`moq1 ${category} · 0F1E`);
    }
    expect(displayName("XX_AD96", "band")).toBe("moq1 band 1");
    expect(displayName("XX_B65A", "ring")).toBe("moq1 ring 1");
    expect(displayName("XX_35d2", "ring")).toBe("moq1 ring 2");
  });

  it("never carries the advertised name", () => {
    expect(displayName("XX_AD96", "band")).not.toContain("XX_");
    expect(displayName("Some Speaker", "band")).toBe("moq1 band");
  });
});
