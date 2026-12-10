// Proves "a new device spec works with zero app changes".
//
// 1. copy platforms/ and devices/ into a temp folder and add a made-up device (a ring that has
//    no sleep feature);
// 2. generate the SDK data for that folder with `moq1 sdk`;
// 3. run test/fake-device.test.ts against that generated folder (MOQ1_SDK_GENERATED), with the
//    app source exactly as it is.
//
// Run: npm run test:fake-device (from apps/whitelabel-web). Needs `uv` and `npm install` done.

import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const repo = path.resolve(app, "../..");

const FAKE_DEVICE = `schema_version: 1
kind: device
id: ring-test-01
name: Throwaway test ring
summary: A made-up ring used only by the fake-device check.
extends: qc-wireless
category: ring
maker: maker-a
status: twin-only
features:
  - time-sync
  - battery
  - firmware-version
  - find-device
  - heart-rate
  - hrv
  - spo2
  - steps
identify:
  name_prefixes: ["TESTRING"]
  hardware_revision_prefixes: ["HW-TEST"]
  confidence: unknown
  source: [community-client]
`;

function run(command, args, options) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    console.error(`fake-device-check: "${command} ${args.join(" ")}" exited with ${result.status}`);
    process.exit(result.status ?? 1);
  }
}

const tmp = mkdtempSync(path.join(tmpdir(), "moq1-fake-device-"));
try {
  cpSync(path.join(repo, "platforms"), path.join(tmp, "platforms"), { recursive: true });
  cpSync(path.join(repo, "devices"), path.join(tmp, "devices"), { recursive: true });
  const ring = path.join(tmp, "devices", "ring", "ring-test-01");
  mkdirSync(ring, { recursive: true });
  writeFileSync(path.join(ring, "device.yaml"), FAKE_DEVICE, "utf8");

  const out = path.join(tmp, "sdk");
  run("uv", ["run", "moq1", "sdk", "--root", tmp, "--target", "ts", "--out", out], { cwd: repo });

  run(process.execPath, [path.join(app, "node_modules", "vitest", "vitest.mjs"), "run"], {
    cwd: app,
    env: { ...process.env, MOQ1_SDK_GENERATED: path.join(out, "src", "generated") },
  });
  console.log("fake-device-check: ok (a new device spec worked with no app change)");
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
