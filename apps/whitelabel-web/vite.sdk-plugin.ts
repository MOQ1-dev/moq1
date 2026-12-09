// Lets a build or test swap the SDK's generated data folder (specs, devices, capabilities...) for
// another one, without touching the SDK or the app. Used by `scripts/fake-device-check.mjs` to prove
// that a new device spec works with zero app changes.
//
// How: the SDK imports its data with relative paths ("./generated/..."). When an override folder is
// given, any relative import that lands inside the SDK's generated folder is redirected to the same
// file in the override folder, and the generated files' own imports of the hand-written runtime
// ("../runtime/...") are redirected back into the SDK. With no override this plugin does nothing.

import path from "node:path";
import type { Plugin } from "vite";

function inside(file: string, dir: string): boolean {
  const rel = path.relative(dir, file);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

export function sdkGenerated(sdkSrc: string, override?: string): Plugin {
  const generated = path.join(sdkSrc, "generated");
  const overrideDir = override ? path.resolve(override) : undefined;
  const overrideRoot = overrideDir ? path.dirname(overrideDir) : undefined;
  return {
    name: "moq1-sdk-generated",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!overrideDir || !overrideRoot || !importer || !source.startsWith(".")) return null;
      const from = path.dirname(importer.split("?")[0] as string);
      const target = path.resolve(from, source);
      let redirected: string | undefined;
      if (inside(target, generated)) {
        redirected = path.join(overrideDir, path.relative(generated, target));
      } else if (inside(importer, overrideDir) && !inside(target, overrideDir)) {
        redirected = path.join(sdkSrc, path.relative(overrideRoot, target));
      }
      if (!redirected) return null;
      return this.resolve(redirected, importer, { ...options, skipSelf: true });
    },
  };
}
