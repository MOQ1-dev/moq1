import { describe, expect, it } from "vitest";
import { STAND_NAMES, displayName, friendlyName, listedCategory, selectsName, standSuffix } from "../src";

// The advertised names here are made up: a made-up prefix and the stand's 4-hex suffixes.

describe("name selectors", () => {
  it("accept the full name, the sticker form, the suffix and the advertised name", () => {
    for (const s of ["moq1 ring 1", "MOQ1 Ring 1", "ring 1", "RING 1", " Ring  1 ", "b65a", "XX_b65a"]) {
      expect(selectsName(s, "XX_B65A", "ring"), s).toBe(true);
      expect(selectsName(s, "XX_AD96", "band"), s).toBe(false);
    }
    for (const s of ["moq1 band 1", "band 1", "BAND 1", "  Band   1 "]) {
      expect(selectsName(s, "XX_AD96", "band"), s).toBe(true);
      expect(selectsName(s, "XX_B65A", "ring"), s).toBe(false);
    }
    expect(selectsName("ring 2", "XX_B65A", "ring")).toBe(false);
    expect(selectsName("ring", "XX_B65A", "ring")).toBe(false);
    expect(selectsName("", "XX_B65A", "ring")).toBe(false);
    expect(selectsName(null, "XX_B65A", "ring")).toBe(false);
  });

  it("accept the short form of a generic name", () => {
    for (const s of ["ring · 0F1E", "RING  ·  0f1e", "moq1 ring · 0F1E"]) {
      expect(selectsName(s, "XX_0F1E", "ring"), s).toBe(true);
    }
    expect(selectsName("band · 0F1E", "XX_0F1E", "ring")).toBe(false);
  });

  it("an empty slot selects nothing but still has a category", () => {
    expect(selectsName("band 2", "XX_0F1E", "band")).toBe(false);
    expect(listedCategory("band 2")).toBe("band");
  });

  it("listedCategory knows the listed devices only", () => {
    expect(listedCategory("ring 1")).toBe("ring");
    expect(listedCategory(" RING  1 ")).toBe("ring");
    expect(listedCategory("moq1 ring 1")).toBe("ring");
    expect(listedCategory("band 1")).toBe("band");
    expect(listedCategory("ad96")).toBe("band");
    expect(listedCategory("ring 3")).toBeNull();
    expect(listedCategory("XX_B65A")).toBeNull();
    expect(listedCategory("")).toBeNull();
  });

  it("use the table they are given", () => {
    const table = [{ suffix: "1234", name: "moq1 band 9", category: "band" as const }];
    expect(selectsName("band 9", "XX_1234", "band", table)).toBe(true);
    expect(listedCategory("band 9", table)).toBe("band");
    expect(listedCategory("ring 1", table)).toBeNull();
  });
});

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
