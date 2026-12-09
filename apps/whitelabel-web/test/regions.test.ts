// Regions and the notice: regionFor falls back to the strictest defaults, the brand schema's
// region enum is exactly regions.json plus "unknown", and the notice text follows the data.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { DICTIONARIES, LANGS, setLang, t } from "../src/i18n";
import { noticeLines, regionName } from "../src/privacy/notice";
import { isRegionId, parseRegion, REGION_IDS, REGIONS, regionFor } from "../src/privacy/regions";

afterEach(() => setLang("en", { persist: false }));

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const schema = JSON.parse(readFileSync(path.join(APP, "brand.schema.json"), "utf8")) as { properties: { region: { enum: string[] } } };

describe("regionFor", () => {
  it("returns the entry of a known region", () => {
    expect(regionFor("eu").id).toBe("eu");
    expect(regionFor("us-ca").defaults.min_age).toBe(16);
    expect(regionFor("us-wa").defaults.rights_response_days).toBe(45);
    expect(regionFor("cn").defaults.notice_languages).toEqual(["zh-CN"]);
  });

  it("returns the strictest defaults for unknown, missing or invalid ids", () => {
    for (const id of ["unknown", undefined, null, "", "mars", "EU"]) {
      const region = regionFor(id as string);
      expect(region.id, String(id)).toBe("unknown");
      expect(region.defaults).toEqual({
        sharing: "off",
        consent: "explicit-opt-in",
        export: true,
        delete: true,
        rights_response_days: 30,
        min_age: 16,
        notice_languages: [],
      });
    }
  });

  it("every region shares nothing by default, asks for explicit opt-in, and offers export and delete", () => {
    for (const region of [REGIONS.strictest, ...REGIONS.regions]) {
      expect(region.defaults.sharing, region.id).toBe("off");
      expect(region.defaults.consent, region.id).toBe("explicit-opt-in");
      expect(region.defaults.export, region.id).toBe(true);
      expect(region.defaults.delete, region.id).toBe(true);
    }
  });

  it("parseRegion accepts only the known ids", () => {
    expect(parseRegion("br")).toBe("br");
    expect(parseRegion("mars")).toBe("unknown");
    expect(parseRegion(5)).toBe("unknown");
    expect(isRegionId("us-other")).toBe(true);
    expect(isRegionId("us-xx")).toBe(false);
  });
});

describe("the region lists agree", () => {
  it("brand.schema.json's region enum is regions.json's ids plus unknown", () => {
    expect([...schema.properties.region.enum].sort()).toEqual([...REGIONS.regions.map((r) => r.id), "unknown"].sort());
  });

  it("the ids the code knows (REGION_IDS) are the same list, unknown last", () => {
    expect([...REGION_IDS]).toEqual([...REGIONS.regions.map((r) => r.id), "unknown"]);
  });

  it("every region has a translated name and notice in every language, and the names are lower case", () => {
    for (const code of LANGS) {
      for (const id of REGION_IDS) {
        const dict = DICTIONARIES[code] as Record<string, string>;
        expect(dict[`privacy.region.${id}.name`], `${code} ${id} name`).toBeTruthy();
        expect(dict[`privacy.region.${id}.notice`]?.length, `${code} ${id} notice`).toBeGreaterThan(40);
      }
    }
    for (const code of LANGS) {
      setLang(code, { persist: false });
      for (const id of REGION_IDS) {
        const name = regionName(id);
        expect(name.charAt(0), `${code} ${id}`).toBe(name.charAt(0).toLowerCase()); // house style: no capital at the start
      }
    }
  });
});

describe("noticeLines", () => {
  it("starts with the region's own sentence and ends with what is always true", () => {
    const lines = noticeLines("eu");
    expect(lines[0]).toContain("GDPR");
    expect(lines.at(-2)).toBe("MOQ1 receives nothing.");
    expect(lines.at(-1)).toBe("this is a plain summary, not legal advice.");
  });

  it("states the defaults of the region: days, minimum age, notice language", () => {
    const eu = noticeLines("eu").join("\n");
    expect(eu).toContain("about 30 days");
    expect(eu).toContain("under 16, a parent's or guardian's consent may be needed");
    expect(noticeLines("us-wa").join("\n")).toContain("about 45 days");
    expect(noticeLines("us-wa").join("\n")).not.toContain("parent's or guardian's");
    const unknown = noticeLines("unknown").join("\n");
    expect(unknown).toContain("strictest defaults");
    expect(unknown).toContain("about 30 days");
  });

  it("does not state a minimum age or a deadline as the company's own promise, and us-ca does not contradict itself", () => {
    const ca = noticeLines("us-ca").join("\n");
    expect(ca).not.toContain("or older");
    expect(ca).not.toMatch(/you need to be/);
    expect(ca).toContain("under 16");
    expect(ca).toContain("about 45 days");
    expect(ca).not.toContain("sharing needs opt-in");
  });

  it("asks for a notice language the app does not ship (china), not for one it does (brazil)", () => {
    const cn = noticeLines("cn").join("\n");
    expect(cn).toMatch(/also be available in .*chin/i);
    expect(cn).toContain("under 14, a parent's or guardian's consent may be needed");
    expect(noticeLines("br").join("\n")).not.toContain("also be available in");
    expect(noticeLines("ca").join("\n")).not.toContain("within");
  });

  it("always says: stays on this device, nothing shared unless turned on, export and delete, MOQ1 receives nothing, not legal advice", () => {
    for (const code of LANGS) {
      setLang(code, { persist: false });
      for (const id of REGION_IDS) {
        const lines = noticeLines(id);
        expect(lines, `${code} ${id}`).toContain(t("privacy.notice.local"));
        expect(lines, `${code} ${id}`).toContain(t("privacy.notice.rights"));
        expect(lines, `${code} ${id}`).toContain(t("privacy.notice.moq1"));
        expect(lines, `${code} ${id}`).toContain(t("privacy.notice.legal"));
      }
    }
  });

  it("follows the language: the notice differs between English and the other three", () => {
    const english = noticeLines("eu");
    for (const code of ["pt", "es", "fr"] as const) {
      setLang(code, { persist: false });
      const other = noticeLines("eu");
      expect(other, code).toHaveLength(english.length);
      other.forEach((line, i) => expect(line, `${code} #${i}`).not.toBe(english[i]));
    }
  });
});
