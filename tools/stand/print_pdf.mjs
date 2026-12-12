// Print the stand's SVGs to PDF (and optionally PNG previews) with headless chromium.
//
// usage: node tools/stand/print_pdf.mjs <svg-dir> <out-dir> [--png]
//
// The page size is read from each SVG's width and height (millimetres), so a PDF has exactly
// the paper size of its SVG. The tv page (tv-1920x1080.html) becomes a PNG of exactly that size.
// PDFs and PNGs are not committed (the vendor guard forbids them): the output
// folder is build/stand/, which is gitignored.
//
// Playwright is not a dependency of this folder. It is found in apps/playground or
// apps/whitelabel-web (run `npm ci --prefix apps/playground` once), or in the folder named by
// the MOQ1_PLAYWRIGHT_DIR environment variable (a folder that has node_modules/playwright).
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..", "..");

function loadPlaywright() {
  const candidates = [
    process.env.MOQ1_PLAYWRIGHT_DIR,
    join(root, "apps", "playground"),
    join(root, "apps", "whitelabel-web"),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (!existsSync(join(dir, "node_modules", "playwright"))) continue;
    return createRequire(join(dir, "package.json"))("playwright");
  }
  console.error(
    "print_pdf: playwright not found. run: npm ci --prefix apps/playground (node 22, npm 10),\n" +
      "or set MOQ1_PLAYWRIGHT_DIR. to print without it, see docs/stand/README.md.",
  );
  process.exit(2);
}

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const wantPng = process.argv.includes("--png");
if (args.length !== 2) {
  console.error("usage: node tools/stand/print_pdf.mjs <svg-dir> <out-dir> [--png]");
  process.exit(2);
}
const [svgDir, outDir] = args.map((p) => resolve(p));
mkdirSync(outDir, { recursive: true });

const { chromium } = loadPlaywright();
const browser = await chromium.launch();
try {
  for (const name of readdirSync(svgDir).filter((f) => f.endsWith(".svg")).sort()) {
    const svg = readFileSync(join(svgDir, name), "utf8").replace(/^<\?xml[^>]*>\s*/, "");
    const m = svg.match(/<svg[^>]*\bwidth="([\d.]+)mm"[^>]*\bheight="([\d.]+)mm"/);
    if (!m) {
      console.error(`print_pdf: ${name}: no width and height in mm, skipped`);
      continue;
    }
    const [wmm, hmm] = [m[1], m[2]];
    const html =
      `<!doctype html><meta charset="utf-8"><style>@page{size:${wmm}mm ${hmm}mm;margin:0}` +
      `html,body{margin:0;padding:0}svg{display:block}</style>${svg}`;
    const page = await browser.newPage();
    await page.setContent(html);
    const base = name.replace(/\.svg$/, "");
    await page.pdf({
      path: join(outDir, `${base}.pdf`),
      width: `${wmm}mm`,
      height: `${hmm}mm`,
      printBackground: true,
      pageRanges: "1",
    });
    console.log(`wrote ${join(outDir, `${base}.pdf`)} (${wmm} x ${hmm} mm)`);
    if (wantPng) {
      // a preview at 96 dpi (1 mm is about 3.78 css px)
      await page.setViewportSize({
        width: Math.ceil(Number(wmm) * 3.7795),
        height: Math.ceil(Number(hmm) * 3.7795),
      });
      const shot = join(outDir, `${base}.png`);
      await page.screenshot({ path: shot, clip: { x: 0, y: 0, width: Number(wmm) * 3.7795, height: Number(hmm) * 3.7795 } });
      console.log(`wrote ${shot}`);
    }
    await page.close();
  }
  // the tv page: a 1920 x 1080 PNG of the html file, written whether or not --png is given
  for (const name of readdirSync(svgDir).filter((f) => /^tv-\d+x\d+\.html$/.test(f)).sort()) {
    const [, tw, th] = name.match(/^tv-(\d+)x(\d+)\.html$/);
    const page = await browser.newPage({ viewport: { width: Number(tw), height: Number(th) } });
    await page.setContent(readFileSync(join(svgDir, name), "utf8"));
    const shot = join(outDir, name.replace(/\.html$/, ".png"));
    await page.screenshot({ path: shot, clip: { x: 0, y: 0, width: Number(tw), height: Number(th) } });
    console.log(`wrote ${shot} (${tw} x ${th} px)`);
    await page.close();
  }
} finally {
  await browser.close();
}
