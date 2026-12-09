// Protocol code must not creep into the app: bytes, UUIDs and device ids come from the SDK.

import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEVICE_IDS, PLATFORM_IDS } from "@moq1/sdk";
import { describe, expect, it } from "vitest";

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(APP, "src");
const TESTS = path.join(APP, "test");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

// Tests are scanned too: they build packets with the SDK codec, never from hex text. The only
// file allowed to name things is this one (it holds the patterns), so it is skipped.
const THIS_FILE = fileURLToPath(import.meta.url);
const sources = [...files(SRC), ...files(TESTS).filter((f) => f !== THIS_FILE)].map((file) => ({
  file: path.relative(APP, file),
  text: readFileSync(file, "utf8"),
}));

function offenders(pattern: RegExp): string[] {
  return sources.filter((s) => pattern.test(s.text)).map((s) => s.file);
}

describe("the app source holds no protocol constants", () => {
  it("has source files to check", () => {
    expect(sources.length).toBeGreaterThan(10);
  });

  it("has no hex literals", () => {
    expect(offenders(/\b0[xX][0-9a-fA-F]+\b/)).toEqual([]);
  });

  it("has no byte sequences written as hex text", () => {
    expect(offenders(/\b(?:[0-9A-Fa-f]{2}[ :-]){3,}[0-9A-Fa-f]{2}\b/)).toEqual([]);
  });

  it("has no UUIDs", () => {
    expect(offenders(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)).toEqual([]);
  });

  it("names no device or platform id", () => {
    expect(DEVICE_IDS.length).toBeGreaterThan(0);
    // fake-device.test.ts is the one allowed exception: it tests device resolution against the
    // real registry and the twin, so it has to name a real device and platform.
    const mayName = new Set(["test/fake-device.test.ts"]);
    for (const id of [...DEVICE_IDS, ...PLATFORM_IDS]) {
      const hits = offenders(new RegExp(id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      expect(hits.filter((f) => !mayName.has(f))).toEqual([]);
    }
  });
});
