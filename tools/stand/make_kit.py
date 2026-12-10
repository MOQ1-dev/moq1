#!/usr/bin/env python3
"""Generate the stand's print-ready SVGs (roll-up, A3 poster, A5 table card, sticker sheet).

Everything comes from this one file: the mark from brand/moq1-mark-black.svg (path data inlined),
colours and font families from design/generated/tokens.json (clear theme; no font files are
embedded, the text falls back to system fonts), and the QR codes from tools/stand/qr.py.
Sizes are real millimetres: `width="850mm"` with a viewBox in mm, so a 100% print is exact.

Usage:
  uv run python tools/stand/make_kit.py                  write the files into docs/stand/
  uv run python tools/stand/make_kit.py --check          fail if a committed file is stale
  uv run python tools/stand/make_kit.py --pdf build/stand
                                                         also write PDFs (needs node and
                                                         playwright, see print_pdf.mjs)
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import math
import re
import shutil
import subprocess
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT_DIR = ROOT / "docs" / "stand"

STAND_URL = "https://moq1.dev/stand"
STAND_SHORT = "moq1.dev/stand"
CHALLENGE = (
    "bring your agent. it reads our docs and builds your app. your app talks to a real band, here."
)
LANGUAGES = "4 languages at moq1.dev/stand (EN · PT · ES · FR)"
WELLNESS = "wellness, not medical"
DEVICES = ("band 1", "band 2", "ring 1", "ring 2")


def _load_qr():
    spec = importlib.util.spec_from_file_location("stand_qr_mod", HERE / "qr.py")
    mod = importlib.util.module_from_spec(spec)
    sys.modules.setdefault("stand_qr_mod", mod)
    spec.loader.exec_module(mod)
    return mod


qrlib = _load_qr()


# ---------------------------------------------------------------------------
# inputs: tokens and mark


def load_tokens() -> dict[str, str]:
    """The clear theme's colours and the two font families, from the design tokens."""
    data = json.loads((ROOT / "design" / "generated" / "tokens.json").read_text(encoding="utf-8"))
    out: dict[str, str] = {}
    for tok in data["tokens"]:
        if tok["name"].startswith(("color.", "font.family.")):
            out[tok["name"]] = tok["values"]["clear"]
    return out


def mark_path_data() -> str:
    svg = (ROOT / "brand" / "moq1-mark-black.svg").read_text(encoding="utf-8")
    m = re.search(r'\bd="([^"]+)"', svg)
    if not m:
        raise SystemExit("make_kit: no path data in brand/moq1-mark-black.svg")
    return m.group(1)


# ---------------------------------------------------------------------------
# svg helpers


def n(x: float) -> str:
    s = f"{x:.2f}".rstrip("0").rstrip(".")
    return "0" if s == "-0" else s


def esc(s: str) -> str:
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")


class Kit:
    def __init__(self) -> None:
        self.tok = load_tokens()
        self.mark_d = mark_path_data()
        self.sans = self.tok["font.family.sans"]
        self.mono = self.tok["font.family.mono"]
        self.text = self.tok["color.text"]
        self.muted = self.tok["color.text-muted"]
        self.brand = self.tok["color.brand"]
        self.border = self.tok["color.border"]
        self.paper = self.tok["color.surface"]
        self._qr = qrlib.encode(STAND_URL, "M")

    # -- text --------------------------------------------------------------

    def width(self, s: str, size: float, mono: bool = False, bold: bool = False) -> float:
        """A rough text width: sans averages 0.56 em (0.6 bold), mono is 0.6 em."""
        em = 0.6 if mono or bold else 0.56
        return len(s) * size * em

    def wrap(self, s: str, size: float, maxw: float, bold: bool = False) -> list[str]:
        lines: list[str] = []
        cur = ""
        for word in s.split():
            trial = f"{cur} {word}".strip()
            if cur and self.width(trial, size, bold=bold) > maxw:
                lines.append(cur)
                cur = word
            else:
                cur = trial
        if cur:
            lines.append(cur)
        return lines

    def text_lines(
        self,
        lines: list[str],
        x: float,
        y: float,
        size: float,
        *,
        anchor: str = "start",
        fill: str | None = None,
        bold: bool = False,
        mono: bool = False,
        leading: float = 1.25,
    ) -> str:
        """One <text> with a <tspan> per line; y is the baseline of the first line."""
        fam = self.mono if mono else self.sans
        weight = ' font-weight="700"' if bold else ""
        spans = "".join(
            f'<tspan x="{n(x)}" dy="{n(0 if i == 0 else size * leading)}">{esc(line)}</tspan>'
            for i, line in enumerate(lines)
        )
        return (
            f'<text x="{n(x)}" y="{n(y)}" font-size="{n(size)}" font-family="{fam}"{weight} '
            f'text-anchor="{anchor}" fill="{fill or self.text}">{spans}</text>'
        )

    # -- shapes --------------------------------------------------------------

    def mark(self, x: float, y: float, size: float) -> str:
        s = size / 512
        return (
            f'<path transform="translate({n(x)} {n(y)}) scale({n(s)})" fill="#000" '
            f'fill-rule="evenodd" d="{self.mark_d}"/>'
        )

    def qr(self, x: float, y: float, size: float) -> str:
        """The QR with its quiet zone: `size` is the full square, white behind, in mm."""
        total = qrlib.total_size(self._qr)
        s = size / total
        return (
            f'<g transform="translate({n(x)} {n(y)}) scale({n(s)})" shape-rendering="crispEdges">'
            f'<rect width="{total}" height="{total}" fill="#fff"/>'
            f'<path fill="#000" d="{qrlib.to_path(self._qr)}"/></g>'
        )

    def svg(self, w: float, h: float, title: str, body: list[str], comment: str = "") -> str:
        head = (
            f'<svg xmlns="http://www.w3.org/2000/svg" width="{n(w)}mm" height="{n(h)}mm" '
            f'viewBox="0 0 {n(w)} {n(h)}" role="img" aria-label="{esc(title)}">'
        )
        parts = ['<?xml version="1.0" encoding="UTF-8"?>']
        if comment:
            parts.append(f"<!-- {comment} -->")
        parts.append(head)
        parts.append(f"<title>{esc(title)}</title>")
        parts.append(f'<rect width="{n(w)}" height="{n(h)}" fill="{self.paper}"/>')
        parts += body
        parts.append("</svg>")
        return "\n".join(parts) + "\n"

    # -- shared content ---------------------------------------------------------

    def steps(self) -> list[tuple[str, str]]:
        return [
            ("design your app", "moq1.dev/playground → app config"),
            ("give the prompt to your agent", "copy it from moq1.dev/stand"),
            ("connect to a real device", "band 1, band 2, ring 1 or ring 2"),
        ]


@dataclass
class Block:
    h: float
    draw: Callable[[float], str]  # draws the block with its top edge at y


# ---------------------------------------------------------------------------
# poster (roll-up and A3 share this layout)


def poster(
    kit: Kit, w: float, h: float, *, title: str, bottom_reserve: float, top: float, big: float
) -> str:
    """Stack the blocks top to bottom and spread the spare height as equal gaps.

    Widths are relative to the page (u is 1% of the width), so the same layout fits the A3
    poster and the roll-up; `big` makes type and the QR larger on the taller roll-up.
    """
    u = w / 100
    cx = w / 2
    side = 8 * u
    cw = w - 2 * side
    blocks: list[Block] = []

    # header: mark and name side by side, tagline under
    mark_s = 12 * u * big
    name_size = 8.5 * u * big
    tag_size = 4.6 * u * big
    name_w = kit.width("MOQ1.dev", name_size, bold=True)
    gap_h = 2.5 * u * big
    row_w = mark_s + gap_h + name_w
    head_h = mark_s + 2.5 * u * big + tag_size

    def draw_header(y: float) -> str:
        x0 = cx - row_w / 2
        base = y + mark_s * 0.5 + name_size * 0.36
        return (
            kit.mark(x0, y, mark_s)
            + kit.text_lines(
                ["MOQ1.dev"], x0 + mark_s + gap_h, base, name_size, bold=True, leading=1
            )
            + kit.text_lines(
                ["MOQ: 1."],
                cx,
                y + mark_s + 2.5 * u * big + tag_size * 0.8,
                tag_size,
                anchor="middle",
                fill=kit.brand,
                bold=True,
            )
        )

    blocks.append(Block(head_h, draw_header))

    # the challenge
    ch_size = 4.7 * u * big
    ch_lines = kit.wrap(CHALLENGE, ch_size, cw, bold=True)
    ch_h = ch_size * (1 + 1.3 * (len(ch_lines) - 1))

    def draw_challenge(y: float) -> str:
        return kit.text_lines(
            ch_lines, cx, y + ch_size * 0.8, ch_size, anchor="middle", bold=True, leading=1.3
        )

    blocks.append(Block(ch_h, draw_challenge))

    # three steps
    st_title = 4.2 * u * big
    st_sub = 3.3 * u * big
    circ = 3.4 * u * big
    row_gap = 2.6 * u * big
    steps = kit.steps()
    text_x = side + 2 * circ + 2.5 * u * big
    text_w = w - side - text_x
    max_title_lines = max(len(kit.wrap(t, st_title, text_w, bold=True)) for t, _ in steps)
    row_h = max(2 * circ, st_title * (1 + 1.25 * (max_title_lines - 1)) + st_sub * 1.6)

    def draw_steps(y: float) -> str:
        out = []
        for i, (t, sub) in enumerate(steps):
            ry = y + i * (row_h + row_gap)
            ccx, ccy = side + circ, ry + row_h / 2
            out.append(f'<circle cx="{n(ccx)}" cy="{n(ccy)}" r="{n(circ)}" fill="{kit.brand}"/>')
            out.append(
                kit.text_lines(
                    [str(i + 1)],
                    ccx,
                    ccy + circ * 0.36,
                    circ * 1.15,
                    anchor="middle",
                    fill="#fff",
                    bold=True,
                    leading=1,
                )
            )
            tl = kit.wrap(t, st_title, text_w, bold=True)
            sl = kit.wrap(sub, st_sub, text_w)
            title_h = st_title * (1 + 1.25 * (len(tl) - 1))
            top_y = ccy - (title_h + st_sub * 1.4) / 2
            out.append(kit.text_lines(tl, text_x, top_y + st_title * 0.85, st_title, bold=True))
            out.append(
                kit.text_lines(sl, text_x, top_y + title_h + st_sub * 1.15, st_sub, fill=kit.muted)
            )
        return "".join(out)

    blocks.append(Block(3 * row_h + 2 * row_gap, draw_steps))

    # the QR and its address
    qr_s = 36 * u * big
    url_size = 5 * u * big
    qr_h = qr_s + 1.5 * u * big + url_size

    def draw_qr(y: float) -> str:
        return kit.qr(cx - qr_s / 2, y, qr_s) + kit.text_lines(
            [STAND_SHORT],
            cx,
            y + qr_s + 1.5 * u * big + url_size * 0.85,
            url_size,
            anchor="middle",
            bold=True,
            mono=True,
            leading=1,
        )

    blocks.append(Block(qr_h, draw_qr))

    # footer
    ft_size = 2.9 * u * big
    ft_h = ft_size * 2.4

    def draw_footer(y: float) -> str:
        return kit.text_lines(
            [WELLNESS], cx, y + ft_size * 0.85, ft_size, anchor="middle", fill=kit.muted, bold=True
        ) + kit.text_lines(
            [LANGUAGES],
            cx,
            y + ft_size * 2.3,
            ft_size,
            anchor="middle",
            fill=kit.muted,
        )

    blocks.append(Block(ft_h, draw_footer))

    usable = h - top - bottom_reserve
    # math.fsum is exact, so the output is the same on every python (sum() changed in 3.12)
    spare = usable - math.fsum(b.h for b in blocks)
    if spare < 2.5 * u * (len(blocks) - 1):
        raise SystemExit(f"make_kit: {title}: content does not fit ({spare:.1f} mm spare)")
    gap = min(spare / (len(blocks) - 1), 14 * u)
    # centre the stack in the usable area when the gaps are capped
    y = top + (spare - gap * (len(blocks) - 1)) / 2
    body = []
    for b in blocks:
        body.append(b.draw(y))
        y += b.h + gap
    return kit.svg(
        w,
        h,
        title,
        body,
        comment=(
            f"bottom {n(bottom_reserve)} mm is kept free of content (roll-up stands hide it)"
            if bottom_reserve >= 100
            else "generated by tools/stand/make_kit.py; do not edit by hand"
        ),
    )


def rollup(kit: Kit) -> str:
    # roll-up stands cover the bottom of the banner: nothing that matters in the bottom 15 cm.
    # the top 4 cm is kept clear as well (the cassette clamps it).
    return poster(
        kit,
        850,
        2000,
        title="MOQ1.dev roll-up banner, 85 x 200 cm",
        bottom_reserve=150,
        top=60,
        big=1.2,
    )


def poster_a3(kit: Kit) -> str:
    return poster(
        kit,
        297,
        420,
        title="MOQ1.dev poster, A3 portrait",
        bottom_reserve=12,
        top=12,
        big=0.88,
    )


# ---------------------------------------------------------------------------
# table card: A5 landscape


def table_card(kit: Kit) -> str:
    """A5 landscape (210 x 148 mm). Landscape because the card stands on the table, wider than
    tall, and three steps read best as three rows with the QR beside them."""
    w, h = 210.0, 148.0
    body: list[str] = []
    m = 10.0
    # header
    body.append(kit.mark(m, 8, 12))
    body.append(kit.text_lines(["MOQ1.dev"], m + 15, 17.3, 8, bold=True, leading=1))
    body.append(
        kit.text_lines(["MOQ: 1."], w - m, 17.3, 5.5, anchor="end", fill=kit.brand, bold=True)
    )
    # steps, big
    row_h, circ = 25.0, 6.5
    for i, (t, sub) in enumerate(kit.steps()):
        ry = 28 + i * row_h
        cy = ry + circ
        body.append(f'<circle cx="{n(m + circ)}" cy="{n(cy)}" r="{n(circ)}" fill="{kit.brand}"/>')
        body.append(
            kit.text_lines(
                [str(i + 1)], m + circ, cy + 2.9, 8, anchor="middle", fill="#fff", bold=True
            )
        )
        body.append(kit.text_lines([t], m + 2 * circ + 5, cy - 0.6, 7, bold=True, leading=1))
        body.append(kit.text_lines([sub], m + 2 * circ + 5, cy + 6, 4.6, fill=kit.muted))
    # qr, small, at the right
    qr_s = 44.0
    qx = w - m - qr_s
    body.append(kit.qr(qx, 26, qr_s))
    body.append(
        kit.text_lines(
            [STAND_SHORT],
            qx + qr_s / 2,
            26 + qr_s + 5,
            4.4,
            anchor="middle",
            bold=True,
            mono=True,
            leading=1,
        )
    )
    # the two tracks
    body.append(f'<line x1="{n(m)}" y1="108" x2="{n(w - m)}" y2="108" stroke="{kit.border}"/>')
    col_w = (w - 2 * m - 10) / 2
    tracks = [
        ("web track: about 5 minutes", "chrome on a laptop or an android phone."),
        ("android track", "bring a laptop with android studio and an android phone."),
    ]
    for i, (t, sub) in enumerate(tracks):
        x = m + i * (col_w + 10)
        body.append(kit.text_lines([t], x, 116, 4.8, bold=True, leading=1))
        body.append(kit.text_lines(kit.wrap(sub, 4, col_w), x, 122, 4, fill=kit.muted))
    body.append(
        kit.text_lines([WELLNESS], m, 140, 3.4, fill=kit.muted, bold=True, leading=1)
        + kit.text_lines([LANGUAGES], w - m, 140, 3.4, anchor="end", fill=kit.muted, leading=1)
    )
    return kit.svg(
        w,
        h,
        "MOQ1.dev table card, A5 landscape",
        body,
        comment="generated by tools/stand/make_kit.py; do not edit by hand",
    )


# ---------------------------------------------------------------------------
# stickers: one A4 sheet


def _sticker(kit: Kit, name: str, x: float, y: float, w: float, h: float, small: bool) -> str:
    """One sticker with its outline and four cut marks just outside the corners."""
    out: list[str] = []
    r = 1.2 if small else 2.0
    out.append(
        f'<rect x="{n(x)}" y="{n(y)}" width="{n(w)}" height="{n(h)}" rx="{n(r)}" '
        f'fill="#fff" stroke="{kit.border}" stroke-width="0.25"/>'
    )
    mark_len, off = (1.5, 1.0) if small else (3.0, 2.0)
    for cx_, sx in ((x, -1), (x + w, 1)):
        for cy_, sy in ((y, -1), (y + h, 1)):
            px, py = cx_ + sx * off, cy_ + sy * off
            out.append(
                f'<path d="M{n(px)} {n(cy_)}h{n(sx * mark_len)}M{n(cx_)} {n(py)}'
                f'v{n(sy * mark_len)}" stroke="#000" stroke-width="0.2" fill="none"/>'
            )
    word, num = name.split()
    pad = 1.0 if small else 3.0
    # the small QR is 14 mm with its quiet zone: 14 / 33 modules = 0.42 mm per module
    qr_s = 14.0 if small else 21.0
    qx = x + w - pad - qr_s
    qy = y + (h - qr_s) / 2
    out.append(kit.qr(qx, qy, qr_s))
    fam = kit.sans
    if small:
        # too narrow for one line beside the QR: the word over the number
        out.append(
            f'<text x="{n(x + pad)}" y="{n(y + 5.4)}" font-family="{fam}" font-weight="700" '
            f'fill="{kit.text}"><tspan font-size="2.8">{esc(word)} </tspan>'
            f'<tspan x="{n(x + pad)}" dy="7.2" font-size="7.5">{esc(num)}</tspan></text>'
        )
    else:
        # one line: the word small, the number big; it must end left of the QR
        out.append(
            f'<text x="{n(x + pad)}" y="{n(y + h / 2 + 4)}" font-family="{fam}" '
            f'font-weight="700" fill="{kit.text}"><tspan font-size="5">{esc(word)} </tspan>'
            f'<tspan font-size="11">{esc(num)}</tspan></text>'
        )
    if not small:
        out.append(
            kit.text_lines(
                [STAND_SHORT],
                x + pad,
                y + h - 4.0,
                2.4,
                fill=kit.muted,
                mono=True,
                leading=1,
            )
        )
    return "".join(out)


def stickers(kit: Kit) -> str:
    """A4 portrait (210 x 297 mm): four 50 x 30 mm stickers in two columns, then the four
    25 x 15 mm variants in a row. Gaps are wide enough for the cut marks."""
    w, h = 210.0, 297.0
    body: list[str] = []
    body.append(
        kit.text_lines(
            ["MOQ1 stand stickers: cut along the marks, print at 100% (actual size)."],
            15,
            14,
            4,
            fill=kit.muted,
            leading=1,
        )
    )
    big_w, big_h = 50.0, 30.0
    xs = [35.0, 125.0]
    ys = [30.0, 80.0]
    for i, name in enumerate(DEVICES):
        body.append(_sticker(kit, name, xs[i % 2], ys[i // 2], big_w, big_h, small=False))
    body.append(
        kit.text_lines(
            ["small variants, for a ring's case or a tag"], 15, 133, 4, fill=kit.muted, leading=1
        )
    )
    sw, sh = 25.0, 15.0
    for i, name in enumerate(DEVICES):
        body.append(_sticker(kit, name, 20 + i * 45.0, 145, sw, sh, small=True))
    body.append(
        kit.text_lines(
            [
                "every sticker holds the same QR, to " + STAND_SHORT + ".",
                "scan every sticker with a phone before you stick it (required).",
            ],
            15,
            180,
            4,
            fill=kit.muted,
        )
    )
    return kit.svg(
        w,
        h,
        "MOQ1.dev device stickers, A4 sheet",
        body,
        comment="generated by tools/stand/make_kit.py; do not edit by hand",
    )


# ---------------------------------------------------------------------------
# driver

FILES: dict[str, Callable[[Kit], str]] = {
    "rollup.svg": rollup,
    "poster-a3.svg": poster_a3,
    "table-card-a5.svg": table_card,
    "stickers.svg": stickers,
}


def build_all() -> dict[str, str]:
    kit = Kit()
    return {name: fn(kit) for name, fn in FILES.items()}


def check(out_dir: Path) -> list[str]:
    stale = []
    for name, content in build_all().items():
        p = out_dir / name
        if not p.is_file() or p.read_text(encoding="utf-8") != content:
            stale.append(name)
    return stale


def write(out_dir: Path) -> list[Path]:
    out_dir.mkdir(parents=True, exist_ok=True)
    paths = []
    for name, content in build_all().items():
        p = out_dir / name
        p.write_text(content, encoding="utf-8")
        paths.append(p)
    return paths


def make_pdfs(svg_dir: Path, pdf_dir: Path) -> int:
    node = shutil.which("node")
    if not node:
        print("make_kit: node is not installed; see docs/stand/README.md to print from the svg")
        return 2
    cmd = [node, str(HERE / "print_pdf.mjs"), str(svg_dir), str(pdf_dir)]
    return subprocess.run(cmd, check=False).returncode


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="generate the stand's print-ready svgs")
    ap.add_argument("--out", default=str(OUT_DIR), help="output folder (default: docs/stand)")
    ap.add_argument("--check", action="store_true", help="fail if a committed file is stale")
    ap.add_argument("--pdf", metavar="OUTDIR", help="also write one PDF per svg into OUTDIR")
    args = ap.parse_args(argv)
    out_dir = Path(args.out)
    if args.check:
        stale = check(out_dir)
        if stale:
            print("stale: " + ", ".join(stale) + " (run: uv run python tools/stand/make_kit.py)")
            return 1
        print("stand kit is up to date")
        return 0
    for p in write(out_dir):
        print(f"wrote {p}")
    if args.pdf:
        return make_pdfs(out_dir, Path(args.pdf))
    return 0


if __name__ == "__main__":
    sys.exit(main())
