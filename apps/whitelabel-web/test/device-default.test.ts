import { describe, expect, it } from "vitest";
import { defaultCandidate } from "../src/device";

describe("defaultCandidate (the picker's starting choice)", () => {
  const candidates = ["dev-a", "dev-b"];

  it("is the brand's device when it is among the candidates", () => {
    expect(defaultCandidate(candidates, "dev-b")).toBe("dev-b");
    expect(defaultCandidate(candidates, "dev-a")).toBe("dev-a");
  });

  it("is the first candidate when the brand has no device or one that is not offered", () => {
    expect(defaultCandidate(candidates)).toBe("dev-a");
    expect(defaultCandidate(candidates, "dev-z")).toBe("dev-a");
  });

  it("is nothing when there are no candidates", () => {
    expect(defaultCandidate([], "dev-b")).toBeUndefined();
  });
});
