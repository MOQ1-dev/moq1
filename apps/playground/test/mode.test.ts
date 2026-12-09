import { describe, expect, it } from "vitest";
import { chooseMode, type ModeEnv } from "../src/views/mode.ts";

const desktop: ModeEnv = {
  webgl: true,
  deviceMemory: 8,
  hardwareConcurrency: 8,
  coarsePointer: false,
  viewportWidth: 1440,
};

describe("chooseMode", () => {
  it("uses 3d on a capable desktop", () => {
    expect(chooseMode(desktop)).toBe("3d");
  });
  it("uses 2d without WebGL", () => {
    expect(chooseMode({ ...desktop, webgl: false })).toBe("2d");
  });
  it("uses 2d on low memory, 3d at exactly 4 GB", () => {
    expect(chooseMode({ ...desktop, deviceMemory: 2 })).toBe("2d");
    expect(chooseMode({ ...desktop, deviceMemory: 4 })).toBe("3d");
  });
  it("uses 2d with two cores or fewer, 3d with three", () => {
    expect(chooseMode({ ...desktop, hardwareConcurrency: 2 })).toBe("2d");
    expect(chooseMode({ ...desktop, hardwareConcurrency: 3 })).toBe("3d");
  });
  it("ignores memory and cores when unknown", () => {
    expect(chooseMode({ webgl: true, coarsePointer: false, viewportWidth: 1280 })).toBe("3d");
  });
  it("uses 2d for a coarse pointer on a narrow viewport (phones)", () => {
    expect(chooseMode({ ...desktop, coarsePointer: true, viewportWidth: 390 })).toBe("2d");
  });
  it("keeps 3d for a coarse pointer on a wide viewport (large tablet)", () => {
    expect(chooseMode({ ...desktop, coarsePointer: true, viewportWidth: 1024 })).toBe("3d");
  });
  it("keeps 3d for a fine pointer on a narrow window", () => {
    expect(chooseMode({ ...desktop, viewportWidth: 500 })).toBe("3d");
  });
});
