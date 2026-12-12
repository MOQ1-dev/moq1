# the stand kit

the printables for the "send in your agent" stand, and the tools that make them. everything here
is generated from one script, so a change to the wording or the sizes is one edit and one run.

for the crew at the stand, read [runbook.md](runbook.md).

## files

| file | what it is | paper |
|---|---|---|
| `rollup.svg` | roll-up banner. the bottom 15 cm holds nothing important, because roll-up stands hide it. | 85 x 200 cm (`850mm` x `2000mm`) |
| `poster-a3.svg` | the same content as a poster | A3 portrait, 297 x 420 mm |
| `table-card-a5.svg` | the three steps big, a small QR, the two tracks | A5 landscape, 210 x 148 mm |
| `stickers.svg` | four device stickers (band 1, band 2, ring 1, ring 2), each at 50 x 30 mm and at 25 x 15 mm, with cut marks | one A4 sheet |
| `sign-a4.svg` | the "take a photo of this (or scan the QR) and send it to your agent" sign: the headline, the address `moq1.dev/stand` as big plain text (an agent can read it from a phone photo even when the QR does not scan), a large QR, three tiny steps and "no account, no app store" | A4 portrait, 210 x 297 mm |
| `tv-1920x1080.html` | the same content laid out for a screen: headline, steps and last line on the left, the QR and the address on the right. one self-contained file (inline css and svg, no request to anywhere) | 1920 x 1080 css px |
| `runbook.md` | the crew's guide: what to bring, setup, the flow, fallbacks, a 30-second pitch | - |

every QR points to `https://moq1.dev/stand`. the files are plain SVG in real millimetres (the
`viewBox` is in mm), so a print at 100% is exact. the mark is inlined from `brand/`, the colours
and font names come from the design tokens (clear theme). no font files are embedded: the text
falls back to the system's sans and mono fonts, so print from the same machine you checked on.

## decisions

- **english on the printables.** the stand is in shenzhen with an international crowd, and one
  language keeps the print simple. the page at moq1.dev/stand is in four languages (EN, PT, ES,
  FR); the printables carry no footer line.
- **the table card is landscape.** it stands on a table, wider than tall, and three steps read
  best as three rows with the QR beside them.
- **small stickers are stacked.** at 25 x 15 mm the name does not fit beside the QR on one line,
  so the word sits over the number.

- **the headline is the instruction.** every printed piece leads with "take a photo of this (or
  scan the QR) and send it to your agent". the older "bring your agent..." line stays under it on
  the roll-up and the A3 poster. the big stickers say "scan me, send it to your agent".
- **the tv page uses the clear theme**, black text on white like the printed kit, so the QR has
  its white quiet zone and scans from a screen. the site's dark terminal look is not used here.
- **the address is one line on the sign.** 14 characters in mono bold fill the A4 width at about
  the A4 width, letters about 15 mm tall; a second line would split the address.

## regenerate

```sh
uv run python tools/stand/make_kit.py            # rewrites the SVGs and the tv page in docs/stand/
uv run python tools/stand/make_kit.py --check    # fails when a committed file is stale
```

the QR comes from `tools/stand/qr.py`, a small encoder in pure python (no online service, no
dependency): byte mode, level `M`, version picked by length (the stand address needs version 2),
all eight masks scored. `tests/test_stand_qr.py` checks that the codewords placed in the matrix
are valid reed-solomon codewords. to see one in the terminal: `uv run python tools/stand/qr.py
https://moq1.dev/stand`.

## print

PDFs are never committed (the vendor guard forbids them), so they are made on demand.

- **with the repo's browser tooling (optional).** needs node 22 and playwright, which
  `apps/playground` already installs (`npm ci --prefix apps/playground`):
  `uv run python tools/stand/make_kit.py --pdf build/stand`. it opens each SVG in chromium and
  writes a PDF of exactly the SVG's paper size into `build/stand/` (gitignored). if playwright
  lives elsewhere, set `MOQ1_PLAYWRIGHT_DIR` to a folder that has `node_modules/playwright`.
- **from chrome, by hand.** open the SVG in chrome, print, choose the paper size of the file,
  scale 100% ("actual size", not "fit to page"), margins none, background graphics on.
- **the roll-up.** send `rollup.svg` to the print shop (most accept SVG or convert it), or make
  the PDF as above, or with inkscape if installed:
  `inkscape rollup.svg --export-type=pdf --export-filename=rollup.pdf`. ask the shop to print at
  100% on 85 x 200 cm, and to keep the file's text as text or send fonts with it if they
  outline it.
- **stickers.** print on A4 sticker paper at 100%, cut along the marks.
- **the A4 sign.** print `sign-a4.svg` (or its PDF from the step above) on A4 at 100%, "actual
  size", margins none, background graphics on. check from a phone that the address reads and the
  QR scans from 1 metre.
- **the tv page.** open `tv-1920x1080.html` in a browser on the screen and go full screen (F11, or
  cmd+ctrl+f on a mac); it is exactly 1920 x 1080 css px, so set the screen to 1080p. or show the
  PNG: `make_kit.py --pdf OUTDIR` also writes `OUTDIR/tv-1920x1080.png`, 1920 x 1080 pixels, from
  the html (needs the same node and playwright). PDFs and PNGs are never committed.

## scan every printed QR with a phone before the stand

this is mandatory. scan every small sticker (25 x 15 mm) with a phone before sticking it, and scan
every other printed piece too, with at least two phones, from the distance a visitor will use.
the small stickers have a module about 0.42 mm wide: if one does not scan on your printer, print
the sheet again at a higher quality setting or use the 50 x 30 mm sticker on the ring's case
instead. the page it opens must be `https://moq1.dev/stand`.

before printing and before the stand, check that https://moq1.dev/stand and the app's "connect
real device" control are live (they ship in the same update as this kit).
