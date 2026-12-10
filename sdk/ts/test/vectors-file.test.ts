// The language-neutral golden vectors, sdk/vectors/examples.json (written by `moq1 sdk`, read by
// the kotlin SDK's tests too): the same conformance checks run on the file, and the file must be
// the same data as the generated EXAMPLES.

import { describe, expect, it } from "vitest";
import { EXAMPLES, type ExampleVector } from "../src/generated/examples";
import { describeVectors } from "./conformance-suite";

const files = import.meta.glob("../../vectors/examples.json", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const raw = Object.values(files)[0] as string;
const fromFile = JSON.parse(raw) as ExampleVector[];

describe("vectors file", () => {
  it("is found", () => {
    expect(Object.keys(files)).toHaveLength(1);
  });

  it("holds the same data as the generated examples", () => {
    expect(fromFile).toEqual(EXAMPLES);
  });
});

describeVectors("conformance vectors from sdk/vectors/examples.json", fromFile);
