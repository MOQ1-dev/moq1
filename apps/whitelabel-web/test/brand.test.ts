import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { brandChoice, DEFAULT_BRAND, loadBrand, parseBrand, validateBrand } from "../src/brand";
import { exampleBrandIds } from "../vite.brands-plugin";

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const INTEGRATIONS = path.join(APP, "../../integrations");

const good = { name: "Acme", features: ["live"], colors: { primary: "#112233" }, workout: { maxHr: 180 } };

describe("validateBrand", () => {
  it("accepts a complete brand and the shipped default", () => {
    expect(validateBrand(good)).toEqual([]);
    expect(validateBrand(JSON.parse(readFileSync(path.join(APP, "public/brand.json"), "utf8")))).toEqual([]);
  });

  it("accepts every shipped example brand", () => {
    const ids = exampleBrandIds(INTEGRATIONS);
    expect(ids.length).toBeGreaterThanOrEqual(3);
    for (const id of ids) {
      const raw = JSON.parse(readFileSync(path.join(INTEGRATIONS, id, "brand.json"), "utf8"));
      expect(validateBrand(raw), id).toEqual([]);
    }
  });

  it("names the wrong field", () => {
    expect(validateBrand({ ...good, colors: { primary: "not a colour!" } })[0]).toMatch(/^colors\.primary:/);
    expect(validateBrand({ ...good, workout: { maxHr: 20 } })[0]).toMatch(/^workout\.maxHr: must be at least 100/);
    expect(validateBrand({ ...good, features: ["live", 5] })[0]).toMatch(/^features\[1\]:/);
    expect(validateBrand({ ...good, features: ["live", "live"] })[0]).toMatch(/^features: items must be unique/);
    expect(validateBrand({ ...good, taglin: "typo" })[0]).toMatch(/^taglin: is not a known field/);
    expect(validateBrand({ features: [] })[0]).toMatch(/^name: is required/);
    expect(validateBrand([])[0]).toMatch(/^\$: must be an object/);
    expect(validateBrand(null)[0]).toMatch(/^\$:/);
  });

  it("rejects script, data and remote URLs as a logo, keeps relative paths", () => {
    expect(validateBrand({ ...good, logo: "javascript:alert(1)" })).not.toEqual([]);
    expect(validateBrand({ ...good, logo: "data:image/svg+xml;base64,AAAA" })).not.toEqual([]);
    expect(validateBrand({ ...good, logo: "logo.svg" })).toEqual([]);
    // a remote logo is a third-party request: refused
    expect(validateBrand({ ...good, logo: "https://cdn.example.com/logo.png" })).not.toEqual([]);
    expect(validateBrand({ ...good, logo: "" })).toEqual([]);
  });

  it("parseBrand drops a remote logo even when the file was not validated", () => {
    expect(parseBrand({ ...good, logo: "https://cdn.example.com/logo.png" }).logo).toBe("");
    expect(parseBrand({ ...good, logo: "logo.svg" }).logo).toBe("logo.svg");
  });

  it("reads region and privacyPolicy: unknown or invalid is the strictest, the policy defaults to the template", () => {
    expect(validateBrand({ ...good, region: "eu", privacyPolicy: "policy.html" })).toEqual([]);
    expect(validateBrand({ ...good, privacyPolicy: "https://policy.example.test/p" })).toEqual([]);
    expect(validateBrand({ ...good, region: "mars" })[0]).toMatch(/^region: must be one of/);
    expect(validateBrand({ ...good, privacyPolicy: "javascript:alert(1)" })).not.toEqual([]);
    expect(validateBrand({ ...good, privacyPolicy: "http://policy.example.test/p" })).not.toEqual([]);
    expect(parseBrand(good).region).toBe("unknown");
    expect(parseBrand({ ...good, region: "mars" }).region).toBe("unknown");
    expect(parseBrand({ ...good, region: "us-ca" }).region).toBe("us-ca");
    expect(parseBrand(good).privacyPolicy).toBe("privacy-policy.html");
    expect(parseBrand({ ...good, privacyPolicy: "https://policy.example.test/p" }).privacyPolicy).toBe("https://policy.example.test/p");
    expect(parseBrand({ ...good, privacyPolicy: "javascript:alert(1)" }).privacyPolicy).toBe("privacy-policy.html");
  });

  it("the default brand has no region (strictest) and the three examples carry theirs", () => {
    expect(JSON.parse(readFileSync(path.join(APP, "public/brand.json"), "utf8")).region).toBeUndefined();
    const region = (id: string) => JSON.parse(readFileSync(path.join(INTEGRATIONS, id, "brand.json"), "utf8")).region;
    expect(region("gym-chain")).toBe("br");
    expect(region("sleep-programme")).toBe("eu");
    expect(region("corporate-wellness")).toBe("us-ca");
  });

  it("rejects logo paths that climb out of the brand folder or start at the root", () => {
    for (const bad of ["../logo.svg", "a/../b.svg", "a/..", "..", "/etc/passwd", "//evil.example/x.svg", "a/../../b.svg"]) {
      expect(validateBrand({ ...good, logo: bad }), bad).not.toEqual([]);
    }
    for (const ok of ["logo.svg", "img/logo.svg", "a..b.svg", ".hidden.svg", "./logo.svg"]) {
      expect(validateBrand({ ...good, logo: ok }), ok).toEqual([]);
    }
  });

  it("rejects names that exist on every object (constructor, toString, __proto__) as unknown fields", () => {
    for (const key of ["constructor", "toString", "hasOwnProperty"]) {
      expect(validateBrand({ ...good, [key]: "x" })[0], key).toMatch(new RegExp(`^${key}: is not a known field`));
    }
    const proto = JSON.parse('{"name":"Acme","__proto__":{"x":1}}');
    expect(validateBrand(proto)[0]).toMatch(/^__proto__: is not a known field/);
    expect(validateBrand({ ...good, colors: { toString: "red" } })[0]).toMatch(/^colors\.toString: is not a known field/);
  });

  it("checks the webhook", () => {
    const hook = (w: unknown) => validateBrand({ ...good, integrations: { webhook: w } });
    expect(hook({ url: "https://example.com/h", events: ["workout.finished"] })).toEqual([]);
    expect(hook({ url: "http://127.0.0.1:8787/x", events: ["sleep.synced", "workout.finished"] })).toEqual([]);
    expect(hook({ url: "http://localhost:3000/x", events: ["workout.finished"] })).toEqual([]);
    expect(hook({ url: "http://localhost/x", events: ["workout.finished"] })).toEqual([]);
    for (const bad of ["http://example.com/h", "http://localhost.evil.test/h", "http://127.0.0.1.evil.test/h", "http://localhost@evil.test/h", "http://127.0.0.10/h"]) {
      expect(hook({ url: bad, events: ["workout.finished"] })[0], bad).toMatch(/^integrations\.webhook\.url:/);
    }
    expect(hook({ url: "ftp://example.com", events: ["workout.finished"] })[0]).toMatch(/^integrations\.webhook\.url:/);
    expect(hook({ url: "https://user:secret@example.com/", events: ["workout.finished"] })[0]).toMatch(/webhook\.url/);
    expect(hook({ url: "https://example.com", events: [] })[0]).toMatch(/events: needs at least 1/);
    expect(hook({ url: "https://example.com", events: ["blood.pressure"] })[0]).toMatch(/events\[0\]: must be one of/);
    expect(hook({ url: "https://example.com" })[0]).toMatch(/events: is required/);
  });
});

describe("parseBrand", () => {
  it("reads the webhook, keeping known events only", () => {
    const b = parseBrand({ ...good, integrations: { webhook: { url: "https://example.com/h", events: ["sleep.synced", "other"] } } });
    expect(b.integrations.webhook).toEqual({ url: "https://example.com/h", events: ["sleep.synced"] });
    expect(parseBrand(good).integrations).toEqual({});
  });

  it("drops a webhook that is plain http to a remote host (defence in depth)", () => {
    const of = (url: string) => parseBrand({ ...good, integrations: { webhook: { url, events: ["sleep.synced"] } } }).integrations.webhook;
    expect(of("http://example.com/h")).toBeUndefined();
    expect(of("http://localhost.evil.test/h")).toBeUndefined();
    expect(of("http://127.0.0.1:8787/h")).toBeDefined();
    expect(of("http://localhost:1/h")).toBeDefined();
    expect(of("https://example.com/h")).toBeDefined();
  });
});

describe("brandChoice", () => {
  it("uses no brand when the parameter is absent", () => {
    expect(brandChoice("")).toEqual({});
    expect(brandChoice("?other=1")).toEqual({});
  });

  it("accepts lower-case ids with digits and dashes", () => {
    expect(brandChoice("?brand=gym-chain")).toEqual({ id: "gym-chain" });
    expect(brandChoice("?x=1&brand=a1-b2")).toEqual({ id: "a1-b2" });
  });

  it("ignores anything else with a note, and never lets it into a path", () => {
    for (const bad of ["../secret", "Gym", "a/b", "a.b", "", "a%2Fb", "gym chain", "%2e%2e"]) {
      const r = brandChoice(`?brand=${bad}`);
      expect(r.id, bad).toBeUndefined();
      expect(r.note, bad).toMatch(/^brand\.json: .*not a brand id/);
    }
  });
});

type Reply = { ok: boolean; status: number; body?: unknown; throws?: boolean };

function fetcher(routes: Record<string, Reply>) {
  const calls: string[] = [];
  const fn = async (url: string) => {
    calls.push(url);
    const r = routes[url] ?? { ok: false, status: 404 };
    return {
      ok: r.ok,
      status: r.status,
      json: async () => {
        if (r.throws) throw new SyntaxError("Unexpected token <");
        return r.body;
      },
    };
  };
  return { fn, calls };
}

describe("loadBrand", () => {
  it("loads and validates the default brand.json", async () => {
    const { fn, calls } = fetcher({ "brand.json": { ok: true, status: 200, body: good } });
    const r = await loadBrand({}, fn);
    expect(calls).toEqual(["brand.json"]);
    expect(r.brand.name).toBe("Acme");
    expect(r.notes).toEqual([]);
  });

  it("falls back to the defaults with a banner naming the wrong field", async () => {
    const { fn } = fetcher({ "brand.json": { ok: true, status: 200, body: { ...good, colors: { primary: "???" }, workout: { maxHr: 1 } } } });
    const r = await loadBrand({}, fn);
    expect(r.brand).toEqual(DEFAULT_BRAND);
    expect(r.notes).toHaveLength(1);
    expect(r.notes[0]).toMatch(/^brand\.json: .*not valid, using defaults\. fix: colors\.primary: .*workout\.maxHr:/);
  });

  it("does not crash on a missing, broken or non-JSON file", async () => {
    for (const reply of [{ ok: false, status: 404 }, { ok: true, status: 200, throws: true }, { ok: true, status: 200, body: "text" }]) {
      const r = await loadBrand({}, fetcher({ "brand.json": reply }).fn);
      expect(r.brand).toEqual(DEFAULT_BRAND);
      expect(r.notes[0]).toMatch(/^brand\.json/);
    }
    const down = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect((await loadBrand({}, down)).notes[0]).toMatch(/could not be loaded.*Failed to fetch/);
  });

  it("loads an example from /brands and points its logo into the example folder", async () => {
    const { fn, calls } = fetcher({ "brands/gym-chain.json": { ok: true, status: 200, body: { ...good, name: "Gym", logo: "logo.svg" } } });
    const r = await loadBrand({ id: "gym-chain" }, fn);
    expect(calls).toEqual(["brands/gym-chain.json"]);
    expect(r.brand.name).toBe("Gym");
    expect(r.brand.logo).toBe("brands/gym-chain/logo.svg");
    expect(r.notes).toEqual([]);
  });

  it("ignores an id that is not served (or answered with a page) and uses the default brand", async () => {
    for (const reply of [{ ok: false, status: 404 }, { ok: true, status: 200, throws: true }]) {
      const { fn } = fetcher({ "brands/nope.json": reply, "brand.json": { ok: true, status: 200, body: good } });
      const r = await loadBrand({ id: "nope" }, fn);
      expect(r.brand.name).toBe("Acme");
      expect(r.notes[0]).toMatch(/^brand\.json: "nope" is not one of the shipped example brands/);
    }
  });

  it("carries the ignored-parameter note through", async () => {
    const choice = brandChoice("?brand=../x");
    const r = await loadBrand(choice, fetcher({ "brand.json": { ok: true, status: 200, body: good } }).fn);
    expect(r.notes[0]).toBe(choice.note);
    expect(r.brand.name).toBe("Acme");
  });
});

describe("example brand folders", () => {
  it("each has a README and an image next to its brand file; helper folders are not brands", () => {
    for (const id of exampleBrandIds(INTEGRATIONS)) {
      const dir = path.join(INTEGRATIONS, id);
      expect(existsSync(path.join(dir, "README.md")), id).toBe(true);
      const brand = JSON.parse(readFileSync(path.join(dir, "brand.json"), "utf8")) as { logo: string };
      expect(existsSync(path.join(dir, brand.logo)), id).toBe(true);
    }
    expect(readdirSync(INTEGRATIONS)).toEqual(expect.arrayContaining(["gym-chain", "sleep-programme", "corporate-wellness", "receiver"]));
    expect(exampleBrandIds(INTEGRATIONS)).not.toContain("receiver");
  });
});
