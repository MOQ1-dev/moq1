"""Generate the MOQ1 brand PNGs, favicon.ico and the site's favicon set from the SVG masters.

Run: uv run python tools/gen_brand.py   (needs ImageMagick 7: the `magick` command)

The four SVGs in brand/ are the masters; never edit or redraw them. This script writes:
- brand/png/moq1-mark-{black,white}-<size>.png for every size in MARK_SIZES (transparent),
- brand/png/moq1-icon-{dark,light}-<size>.png for every size in ICON_SIZES (square background),
- brand/favicon.ico (16, 32 and 48 px, from the dark icon),
- the site copies: site/favicon.ico, site/favicon.svg, site/apple-touch-icon.png,
  site/icon-192.png, site/icon-512.png and site/mark-white.svg.
"""

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / "brand"
PNG = BRAND / "png"
SITE = ROOT / "site"

MARK_SIZES = (16, 32, 48, 180, 192, 512, 1024)
ICON_SIZES = (16, 32, 48, 180, 192, 512)
ICO_SIZES = (16, 32, 48)

# render the 512-unit viewBox at 2048 px, then downsample: sharp edges at every size
DENSITY = "384"
# no timestamps or other metadata, so a re-run gives the same bytes
STRIP = ["-strip", "-define", "png:exclude-chunks=date,time"]


def magick(*args: str) -> None:
    subprocess.run(["magick", *args], check=True)


def render(svg: Path, size: int, out: Path) -> None:
    magick(
        "-background",
        "none",
        "-density",
        DENSITY,
        str(svg),
        "-resize",
        f"{size}x{size}",
        *STRIP,
        str(out),
    )


def main() -> int:
    if shutil.which("magick") is None:
        print("gen_brand: ImageMagick 7 (`magick`) is not installed", file=sys.stderr)
        return 1
    PNG.mkdir(exist_ok=True)
    for colour in ("black", "white"):
        for size in MARK_SIZES:
            render(BRAND / f"moq1-mark-{colour}.svg", size, PNG / f"moq1-mark-{colour}-{size}.png")
    for tone in ("dark", "light"):
        for size in ICON_SIZES:
            render(BRAND / f"moq1-icon-{tone}.svg", size, PNG / f"moq1-icon-{tone}-{size}.png")
    icons = [str(PNG / f"moq1-icon-dark-{size}.png") for size in ICO_SIZES]
    magick(*icons, str(BRAND / "favicon.ico"))

    # the site serves its favicon set from its own origin (the CSP allows 'self' only)
    shutil.copyfile(BRAND / "favicon.ico", SITE / "favicon.ico")
    shutil.copyfile(BRAND / "moq1-icon-dark.svg", SITE / "favicon.svg")
    shutil.copyfile(BRAND / "moq1-mark-white.svg", SITE / "mark-white.svg")
    shutil.copyfile(PNG / "moq1-icon-dark-180.png", SITE / "apple-touch-icon.png")
    shutil.copyfile(PNG / "moq1-icon-dark-192.png", SITE / "icon-192.png")
    shutil.copyfile(PNG / "moq1-icon-dark-512.png", SITE / "icon-512.png")
    print(f"gen_brand: wrote {PNG.relative_to(ROOT)}/, brand/favicon.ico and the site copies")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
