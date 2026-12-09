// The "about this app" sections: brand name, "built on", wellness not medical, what MOQ1 receives,
// the shared disclaimer, the privacy policy link and the licenses, in every language, drawn from a
// plain list that a later change can extend.

import { afterEach, describe, expect, it } from "vitest";
import { aboutSections } from "../src/about";
import { DEFAULT_BRAND } from "../src/brand";
import { DICTIONARIES, LANGS, setLang } from "../src/i18n";

afterEach(() => setLang("en", { persist: false }));

const brand = { ...DEFAULT_BRAND, name: "Acme Band" };
const byId = (id: string) => aboutSections(brand, "MOQ1.dev").find((s) => s.id === id);

describe("aboutSections", () => {
  it("lists the app, wellness, what MOQ1 receives, the disclaimer, the policy and the licenses, in that order", () => {
    const sections = aboutSections(brand, "MOQ1.dev");
    expect(sections.map((s) => s.id)).toEqual(["app", "wellness", "receives", "disclaimer", "privacy-policy", "licenses"]);
    expect(sections[0]?.heading).toBe("Acme Band");
    expect(sections[0]?.paragraphs).toEqual(["built on MOQ1.dev"]);
  });

  it("carries the shared disclaimer wording and the license ids", () => {
    const disclaimer = byId("disclaimer");
    const licenses = byId("licenses");
    expect(disclaimer?.paragraphs[0]).toContain("software provided as-is");
    expect(disclaimer?.paragraphs[0]).toContain("not medical devices");
    expect(disclaimer?.paragraphs[0]).toContain("MOQ1 does not receive or store their users' data.");
    expect(licenses?.paragraphs[0]).toContain("Apache-2.0");
    expect(licenses?.paragraphs[0]).toContain("CC BY 4.0");
  });

  it("says wellness, not medical, and that MOQ1 receives nothing", () => {
    expect(byId("wellness")?.paragraphs[0]).toContain("not a medical device");
    expect(byId("receives")?.heading).toBe("MOQ1 receives nothing");
    expect(byId("receives")?.paragraphs[0]).toContain("stays on this device");
    expect(byId("receives")?.paragraphs[0]).toContain("MOQ1 receives nothing");
  });

  it("links the privacy policy: the template by default, the brand's own when it sets one", () => {
    expect(byId("privacy-policy")?.link?.href).toBe("privacy-policy.html");
    const own = aboutSections({ ...brand, privacyPolicy: "https://policy.example.test/p" }, "MOQ1.dev").find((s) => s.id === "privacy-policy");
    expect(own?.link?.href).toBe("https://policy.example.test/p");
    expect(byId("disclaimer")?.link).toBeUndefined();
  });

  it("follows the language, and every language keeps the license ids", () => {
    for (const code of LANGS) {
      setLang(code, { persist: false });
      expect(byId("disclaimer")?.paragraphs[0], code).toBe(DICTIONARIES[code]["aboutApp.disclaimer"]);
      expect(byId("disclaimer")?.paragraphs[0], code).toContain("Apache-2.0");
      expect(byId("disclaimer")?.paragraphs[0], code).toContain("CC BY 4.0");
      expect(byId("licenses")?.paragraphs[0], code).toContain("Apache-2.0");
      expect(byId("receives")?.paragraphs[0], code).toContain("MOQ1");
    }
    setLang("pt", { persist: false });
    expect(byId("disclaimer")?.heading).toBe("aviso legal");
  });
});
