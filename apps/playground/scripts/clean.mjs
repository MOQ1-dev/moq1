// Deletes the previous build output only: site/playground/index.html and site/playground/assets/.
// It never touches site/playground/models/ (those files are source, committed to the repo).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, "../../../site/playground");

fs.rmSync(path.join(out, "index.html"), { force: true });
fs.rmSync(path.join(out, "assets"), { recursive: true, force: true });
console.log("clean: removed previous build output in " + out + " (models/ kept)");
