// Size guard, run after `vite build`. Fails (exit 1) if, in site/playground/assets/:
//   - the page shell (the entry JS + CSS, loaded first) is over 30 KB gzip,
//   - the twin chunk (twin + SDK data, loaded right after) is over 120 KB gzip; the SDK sits in its
//     own chunk since the real-band chunk shares it (the bundler names it after one of its modules:
//     `registry-*`, or `client-*` since the measures catalogue), and is counted here; so is the
//     twin's state module (`state-*`) that the studio shares with it since the today header,
//   - the recordings (one small chunk each, loaded per device) are over 60 KB gzip together,
//   - the lazy three-view chunk (3D only) is over 250 KB gzip,
//   - the lazy status-tile chunk (the shared device-status widget, js + css) plus the shared widget
//     code it has in common with the studio (the bundler names that shared chunk after one of its
//     modules: `core-*` before the templates, `device-status-*` since) is over 30 KB gzip,
//   - the lazy studio chunk ("app config", js + css; loaded at page start, after the twin) is over 40 KB gzip,
//   - the lazy build-panel chunk ("start building": the panel, its words, the config check, saved
//     layouts; loaded the first time the panel opens) is over 20 KB gzip,
//   - the lazy real-band chunk (Web Bluetooth panel, js + css; the SDK is not in it) is over 20 KB gzip,
//   - the lazy measurements chunk (the [M] panel, its words and css; loaded the first time it opens) is
//     over 15 KB gzip,
//   - the lazy device-controls chunk ([C]: touches, wear, vibration; js + css) is over 15 KB gzip,
//   - the lazy capability-list chunk ("what this device can do"; js + css) is over 15 KB gzip,
//   - the lazy tap-game chunk ([G]; js + css) is over 20 KB gzip,
// or if any file in site/playground/models/ is over 1 MB.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, "../../../site/playground");
const KB = 1024;
const LIMITS = {
  entryGzip: 30 * KB,
  twinGzip: 120 * KB,
  recordingsGzip: 60 * KB,
  threeGzip: 250 * KB,
  tileGzip: 30 * KB,
  studioGzip: 40 * KB,
  buildGzip: 20 * KB,
  realGzip: 20 * KB,
  measuresGzip: 15 * KB,
  controlsGzip: 15 * KB,
  matrixGzip: 15 * KB,
  gameGzip: 20 * KB,
  modelRaw: 1024 * KB,
};

const gz = (file) => zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;
const fmt = (n) => (n / KB).toFixed(1) + " KB";
const problems = [];

const assets = path.join(out, "assets");
if (!fs.existsSync(assets)) {
  console.error("check-size: no build output in " + assets + " (run vite build first)");
  process.exit(1);
}

const sums = { entry: 0, twin: 0, recordings: 0, three: 0, tile: 0, studio: 0, build: 0, real: 0, measures: 0, controls: 0, matrix: 0, game: 0 };
for (const name of fs.readdirSync(assets)) {
  const file = path.join(assets, name);
  if (/^(status-tile|core|device-status)-.*\.(js|css)$/.test(name)) sums.tile += gz(file);
  else if (/^studio-.*\.(js|css)$/.test(name)) sums.studio += gz(file);
  else if (/^build-.*\.(js|css)$/.test(name)) sums.build += gz(file);
  else if (/^realband-.*\.(js|css)$/.test(name)) sums.real += gz(file);
  else if (/^measures-.*\.(js|css)$/.test(name)) sums.measures += gz(file);
  else if (/^controls-.*\.(js|css)$/.test(name)) sums.controls += gz(file);
  else if (/^matrix-.*\.(js|css)$/.test(name)) sums.matrix += gz(file);
  else if (/^game-.*\.(js|css)$/.test(name)) sums.game += gz(file);
  else if (/^three-view-.*\.js$/.test(name)) sums.three += gz(file);
  // `sdk-*`: a generated SDK table (capabilities, measures) split out since the studio and the side
  // panels share it (named so in vite.config.ts)
  else if (/^(session|registry|client|state|sdk)-.*\.js$/.test(name)) sums.twin += gz(file);
  else if (/^index-.*\.(js|css)$/.test(name)) sums.entry += gz(file);
  else if (/\.js$/.test(name)) sums.recordings += gz(file); // the per-recording chunks
  else if (/\.css$/.test(name)) sums.entry += gz(file);
}
const report = (label, n, limit) => console.log("check-size: " + label + " " + fmt(n) + " gzip (limit " + fmt(limit) + ")");
report("page shell (entry js+css)", sums.entry, LIMITS.entryGzip);
report("twin chunk", sums.twin, LIMITS.twinGzip);
report("recordings", sums.recordings, LIMITS.recordingsGzip);
report("three-view chunk", sums.three, LIMITS.threeGzip);
report("status-tile chunk", sums.tile, LIMITS.tileGzip);
report("studio chunk", sums.studio, LIMITS.studioGzip);
report("build panel chunk", sums.build, LIMITS.buildGzip);
report("real-band chunk", sums.real, LIMITS.realGzip);
report("measurements chunk", sums.measures, LIMITS.measuresGzip);
report("device-controls chunk", sums.controls, LIMITS.controlsGzip);
report("capability-list chunk", sums.matrix, LIMITS.matrixGzip);
report("tap-game chunk", sums.game, LIMITS.gameGzip);
if (sums.entry > LIMITS.entryGzip) problems.push("the page shell is over " + fmt(LIMITS.entryGzip));
if (sums.twin === 0) problems.push("no session chunk found (is the twin still loaded on demand?)");
if (sums.twin > LIMITS.twinGzip) problems.push("the twin chunk is over " + fmt(LIMITS.twinGzip));
if (sums.recordings > LIMITS.recordingsGzip) problems.push("the recordings are over " + fmt(LIMITS.recordingsGzip));
if (sums.three === 0) problems.push("no three-view chunk found (is three.js still lazy-loaded?)");
if (sums.three > LIMITS.threeGzip) problems.push("three-view chunk is over " + fmt(LIMITS.threeGzip));
if (sums.tile === 0) problems.push("no status-tile chunk found (is the widget still lazy-loaded?)");
if (sums.tile > LIMITS.tileGzip) problems.push("the status-tile chunk is over " + fmt(LIMITS.tileGzip));
if (sums.studio === 0) problems.push("no studio chunk found (is the studio still loaded on demand?)");
if (sums.studio > LIMITS.studioGzip) problems.push("the studio chunk is over " + fmt(LIMITS.studioGzip));
if (sums.build === 0) problems.push("no build-panel chunk found (is the start building panel still loaded on demand?)");
if (sums.build > LIMITS.buildGzip) problems.push("the build-panel chunk is over " + fmt(LIMITS.buildGzip));
if (sums.real === 0) problems.push("no real-band chunk found (is the real-band panel still loaded on demand?)");
if (sums.real > LIMITS.realGzip) problems.push("the real-band chunk is over " + fmt(LIMITS.realGzip));
if (sums.measures === 0) problems.push("no measurements chunk found (is the measurements panel still loaded on demand?)");
if (sums.measures > LIMITS.measuresGzip) problems.push("the measurements chunk is over " + fmt(LIMITS.measuresGzip));
for (const [key, label] of [
  ["controls", "device-controls"],
  ["matrix", "capability-list"],
  ["game", "tap-game"],
]) {
  if (sums[key] === 0) problems.push("no " + label + " chunk found (is that panel still loaded on demand?)");
  if (sums[key] > LIMITS[key + "Gzip"]) problems.push("the " + label + " chunk is over " + fmt(LIMITS[key + "Gzip"]));
}

const models = path.join(out, "models");
if (fs.existsSync(models)) {
  for (const name of fs.readdirSync(models)) {
    const size = fs.statSync(path.join(models, name)).size;
    console.log("check-size: models/" + name + " " + fmt(size) + " (limit " + fmt(LIMITS.modelRaw) + ")");
    if (size > LIMITS.modelRaw) problems.push("models/" + name + " is over " + fmt(LIMITS.modelRaw));
  }
}

if (problems.length) {
  for (const p of problems) console.error("check-size: FAIL " + p);
  process.exit(1);
}
console.log("check-size: OK");
