import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const here = path.dirname(fileURLToPath(import.meta.url));
const css = readFileSync(path.join(here, "../src/widgets.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const tokens = readFileSync(path.join(here, "../../../../design/generated/tokens.css"), "utf8");

describe("widgets.css", () => {
  it("has no colour literal: colours come from tokens", () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch)\(/);
  });

  it("only uses tokens that exist", () => {
    const used = new Set([...css.matchAll(/var\((--moq-[\w-]+)\)/g)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(10);
    for (const name of used) expect(tokens, name).toContain(`${name}:`);
  });

  it("prefixes every class with moq-w-", () => {
    const classes = new Set([...css.matchAll(/\.([a-zA-Z][\w-]*)/g)].map((m) => m[1]!));
    for (const name of classes) expect(name, name).toMatch(/^moq-(w|icon)/);
  });

  it("respects reduced motion", () => {
    expect(css).toContain("prefers-reduced-motion: reduce");
  });
});
