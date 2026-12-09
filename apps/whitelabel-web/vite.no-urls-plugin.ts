// keeps addresses the app never uses out of the bundle, so the built app names no external origin
// at all (scripts/check-origins.mjs fails the build otherwise):
//
// - the generated device specs (sdk/ts/src/generated/specs.ts) cite the community projects their
//   notes came from (`sources[].url`); the app shows none of it, so the url becomes "".
// - the brand schema's top-level `$id` and `$schema` are names for editors; the app's validator
//   ignores them, so they are dropped.
//
// the SDK and the schema files themselves are not changed: this only touches what goes into the bundle.

import path from "node:path";
import type { Plugin } from "vite";

const SOURCE_URL = /("url":\s*)"https?:\/\/[^"]*"/g;

export function noExternalUrls(sdkSrc: string, brandSchema: string): Plugin {
  const specs = path.join(sdkSrc, "generated", "specs.ts");
  return {
    name: "moq1-no-external-urls",
    enforce: "pre",
    transform(code, id) {
      const file = path.resolve(id.split("?")[0] as string);
      if (file === specs) return { code: code.replace(SOURCE_URL, '$1""'), map: null };
      if (file === path.resolve(brandSchema)) {
        const schema = JSON.parse(code) as Record<string, unknown>;
        delete schema.$id;
        delete schema.$schema;
        return { code: JSON.stringify(schema), map: null };
      }
      return null;
    },
  };
}
