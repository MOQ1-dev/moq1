import { describe, expect, it } from "vitest";
import { STAND_NAMES, displayName, friendlyName, standSuffix } from "../src";

// The advertised names here are made up: a made-up prefix and the stand's 4-hex suffixes.

describe("friendlyName", () => {
  it("maps the listed suffixes, in any case", () => {
    expect(friendlyName("XX_AD96", "band")).toBe("moq1 band 1");
    expect(friendlyName("XX_ad96", "band")).toBe("moq1 band 1");
    expect(friendlyName("XX_B65A", "ring")).toBe("moq1 ring 1");
    expect(friendlyName("XX_35d2", "ring")).toBe("moq1 ring 2");
    expect(friendlyName("XX_35D2")).toBe("moq1 ring 2");
  });

  it("names an unlisted device of the family by its category and suffix", () => {
    expect(friendlyName("XX_0f1e", "band")).toBe("moq1 band · 0F1E");
    expect(friendlyName("XX_0F1E", "ring")).toBe("moq1 ring · 0F1E");
    expect(friendlyName("XX_0F1E", null)).toBe("moq1 device · 0F1E");
    expect(friendlyName("XX_0F1E", "watch")).toBe("moq1 device · 0F1E");
  });

  it("has no friendly name without a 4-hex suffix, and display never shows the advertised name", () => {
    expect(friendlyName("Speaker", "band")).toBeNull();
    expect(friendlyName(undefined, "band")).toBeNull();
    expect(displayName("Speaker", "band")).toBe("moq1 band");
    expect(displayName(null)).toBe("moq1 device");
    expect(displayName("XX_AD96", "band")).toBe("moq1 band 1");
  });

  it("an empty slot matches nothing", () => {
    const slot = STAND_NAMES.find((d) => d.name === "moq1 band 2");
    expect(slot?.suffix).toBe("");
    const table = [{ suffix: "", name: "moq1 band 2", category: "band" as const }];
    expect(friendlyName("XX_0000", "band", table)).toBe("moq1 band · 0000");
    expect(friendlyName("", "band", table)).toBeNull();
  });

  it("standSuffix reads the last 4 hex characters", () => {
    expect(standSuffix("XX_ab12")).toBe("AB12");
    expect(standSuffix("zzzz")).toBeNull();
    expect(standSuffix("")).toBeNull();
  });

  it("the generated map has the agreed rows", () => {
    expect(STAND_NAMES.map((d) => [d.suffix, d.name, d.category])).toEqual([
      ["AD96", "moq1 band 1", "band"],
      ["", "moq1 band 2", "band"],
      ["B65A", "moq1 ring 1", "ring"],
      ["35D2", "moq1 ring 2", "ring"],
    ]);
  });
});
