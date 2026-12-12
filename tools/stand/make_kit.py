#!/usr/bin/env python3
"""Generate the stand's print-ready SVGs (roll-up, A3 poster, A5 table card, sticker sheet, A4
sign) and the 1920 x 1080 page for a tv screen.

Everything comes from this one file: the mark from brand/moq1-mark-black.svg (path data inlined),
colours and font families from design/generated/tokens.json (clear theme; no font files are
embedded, the text falls back to system fonts), and the QR codes from tools/stand/qr.py.
Sizes are real millimetres: `width="850mm"` with a viewBox in mm, so a 100% print is exact.

Usage:
  uv run python tools/stand/make_kit.py                  write the files into docs/stand/
  uv run python tools/stand/make_kit.py --check          fail if a committed file is stale
  uv run python tools/stand/make_kit.py --pdf build/stand
                                                         also write one PDF per svg and the
                                                         tv page's PNG (needs node and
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
    "bring your agent. it reads our docs and builds your app. "
    "your app talks to a real band or ring, here."
)
HEADLINE = "take a photo of this (or scan the QR) and send it to your agent"
SIGN_STEPS = (
    "take a photo or scan the QR",
    "send it to your agent",
    "your agent builds your app and connects it to band 1, band 2, ring 1 or ring 2",
)
NO_ACCOUNT = "no account, no app store"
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
        # "band 1" and "ring 2" are one word: a line never breaks between the name and its number
        glued = re.sub(r"\b(band|ring) (\d)", "\\1\x00\\2", s)
        for word in glued.split():
            trial = f"{cur} {word}".strip()
            if cur and self.width(trial, size, bold=bold) > maxw:
                lines.append(cur)
                cur = word
            else:
                cur = trial
        if cur:
            lines.append(cur)
        return [line.replace("\x00", " ") for line in lines]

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

    # the headline (take a photo, send it to your agent), then the challenge line under it
    hd_size = 6.0 * u * big
    hd_lines = kit.wrap(HEADLINE, hd_size, cw, bold=True)
    hd_h = hd_size * (1 + 1.2 * (len(hd_lines) - 1))
    ch_size = 3.6 * u * big
    ch_lines = kit.wrap(CHALLENGE, ch_size, cw)
    ch_h = ch_size * (1 + 1.3 * (len(ch_lines) - 1))
    ch_gap = 2.5 * u * big

    def draw_challenge(y: float) -> str:
        return kit.text_lines(
            hd_lines, cx, y + hd_size * 0.8, hd_size, anchor="middle", bold=True, leading=1.2
        ) + kit.text_lines(
            ch_lines,
            cx,
            y + hd_h + ch_gap + ch_size * 0.8,
            ch_size,
            anchor="middle",
            fill=kit.muted,
            leading=1.3,
        )

    blocks.append(Block(hd_h + ch_gap + ch_h, draw_challenge))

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
    # the headline under the header, one line
    body.append(kit.text_lines([HEADLINE], m, 29, 4.8, bold=True, leading=1))
    # steps, big
    row_h, circ = 22.0, 6.5
    for i, (t, sub) in enumerate(kit.steps()):
        ry = 36 + i * row_h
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
    body.append(kit.qr(qx, 34, qr_s))
    body.append(
        kit.text_lines(
            [STAND_SHORT],
            qx + qr_s / 2,
            34 + qr_s + 5,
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
    # content spans y 8..127 mm: with no footer, move it down 6 mm so the top and bottom margins
    # are both about 14 mm
    body = ['<g transform="translate(0 6)">', *body, "</g>"]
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
                ["scan me, send it", "to your agent"],
                x + pad,
                y + h - 6.2,
                2.4,
                fill=kit.muted,
                leading=1.2,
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
# sign: A4 portrait, to be read from a phone photo


def sign_a4(kit: Kit) -> str:
    """A4 portrait (210 x 297 mm): the headline, the address in big plain text (an agent reads it
    from a photo even if the QR does not scan), a large QR, three tiny steps and the last line.
    Blocks are stacked top to bottom with the spare height spread as equal gaps."""
    w, h = 210.0, 297.0
    m = 14.0
    cw = w - 2 * m
    cx = w / 2
    body: list[str] = []

    # header: mark, name, tagline
    mark_s, name_size = 16.0, 11.0
    base = 12 + mark_s * 0.5 + name_size * 0.36
    body.append(kit.mark(m, 12, mark_s))
    body.append(kit.text_lines(["MOQ1.dev"], m + mark_s + 4, base, name_size, bold=True, leading=1))
    body.append(
        kit.text_lines(["MOQ: 1."], w - m, base, 7, anchor="end", fill=kit.brand, bold=True)
    )
    top = 12 + mark_s + 6
    blocks: list[Block] = []

    # the headline
    hd = 14.0
    hd_lines = kit.wrap(HEADLINE, hd, cw, bold=True)
    hd_h = hd * (1 + 1.2 * (len(hd_lines) - 1))
    blocks.append(
        Block(
            hd_h,
            lambda y: kit.text_lines(
                hd_lines, cx, y + hd * 0.8, hd, anchor="middle", bold=True, leading=1.2
            ),
        )
    )

    # the address: mono bold, as wide as the paper allows (14 characters at 0.6 em)
    url_size = math.floor(cw / (len(STAND_SHORT) * 0.6))
    url_h = url_size * 0.75  # about the cap height of a mono face
    blocks.append(
        Block(
            url_h,
            lambda y: kit.text_lines(
                [STAND_SHORT],
                cx,
                y + url_h,
                url_size,
                anchor="middle",
                bold=True,
                mono=True,
                leading=1,
            ),
        )
    )

    # the QR
    qr_s = 84.0
    blocks.append(Block(qr_s, lambda y: kit.qr(cx - qr_s / 2, y, qr_s)))

    # three tiny steps
    st = 5.2
    circ = 4.0
    text_x = m + 2 * circ + 4
    text_w = w - m - text_x
    step_lines = [kit.wrap(s, st, text_w) for s in SIGN_STEPS]
    row_hs = [max(2 * circ, len(ls) * st * 1.25) for ls in step_lines]
    row_gap = 3.0

    def draw_steps(y: float) -> str:
        out = []
        for i, ls in enumerate(step_lines):
            ccy = y + row_hs[i] / 2
            out.append(
                f'<circle cx="{n(m + circ)}" cy="{n(ccy)}" r="{n(circ)}" fill="{kit.brand}"/>'
            )
            out.append(
                kit.text_lines(
                    [str(i + 1)],
                    m + circ,
                    ccy + circ * 0.36,
                    circ * 1.1,
                    anchor="middle",
                    fill="#fff",
                    bold=True,
                    leading=1,
                )
            )
            lines_h = len(ls) * st * 1.25
            out.append(kit.text_lines(ls, text_x, ccy - lines_h / 2 + st * 0.95, st, leading=1.25))
            y += row_hs[i] + row_gap
        return "".join(out)

    blocks.append(Block(math.fsum(row_hs) + row_gap * 2, draw_steps))

    # the last line
    last = 7.0
    blocks.append(
        Block(
            last * 0.8,
            lambda y: kit.text_lines(
                [NO_ACCOUNT],
                cx,
                y + last * 0.8,
                last,
                anchor="middle",
                fill=kit.brand,
                bold=True,
                leading=1,
            ),
        )
    )

    usable = h - top - 12.0
    spare = usable - math.fsum(b.h for b in blocks)
    if spare < 4.0 * (len(blocks) - 1):
        raise SystemExit(f"make_kit: sign-a4: content does not fit ({spare:.1f} mm spare)")
    gap = min(spare / (len(blocks) - 1), 14.0)
    y = top + (spare - gap * (len(blocks) - 1)) / 2
    for b in blocks:
        body.append(b.draw(y))
        y += b.h + gap
    return kit.svg(
        w,
        h,
        "MOQ1.dev sign, A4 portrait",
        body,
        comment="generated by tools/stand/make_kit.py; do not edit by hand",
    )


# ---------------------------------------------------------------------------
# tv page: 1920 x 1080 css px, one self-contained html file


def _nowrap_names(s: str) -> str:
    """Keep "band 1" on one line in the tv page (same rule as Kit.wrap)."""
    return re.sub(r"\b(band|ring) (\d)", r'<span class="nw">\1 \2</span>', s)


def tv_html(kit: Kit) -> str:
    """The sign, landscape, for a screen: headline, steps and the last line on the left, the QR and
    the address on the right. Clear theme (black text on white, like the printed kit) so the QR
    scans from a screen; inline css and svg only, nothing is requested from anywhere."""
    total = qrlib.total_size(kit._qr)
    steps = "".join(
        f'<li><span class="n">{i + 1}</span><span>{_nowrap_names(esc(s))}</span></li>'
        for i, s in enumerate(SIGN_STEPS)
    )
    css = (
        "html,body{margin:0;padding:0;width:1920px;height:1080px;overflow:hidden;"
        f"background:{kit.paper};color:{kit.text};font-family:{kit.sans}}}"
        "body{display:flex}"
        ".l{width:1060px;height:1080px;box-sizing:border-box;padding:72px 40px 72px 96px;"
        "display:flex;flex-direction:column;justify-content:space-between}"
        ".r{width:860px;height:1080px;display:flex;flex-direction:column;align-items:center;"
        "justify-content:center;gap:40px}"
        ".head{display:flex;align-items:center;gap:24px}"
        ".name{font-size:56px;font-weight:700}"
        f".tag{{margin-left:auto;font-size:36px;font-weight:700;color:{kit.brand}}}"
        "h1{margin:0;font-size:84px;line-height:1.12;font-weight:700}"
        "ol{margin:0;padding:0;list-style:none;font-size:38px;line-height:1.3}"
        "li{display:flex;align-items:center;gap:24px;margin-bottom:22px}"
        f".n{{flex:none;width:60px;height:60px;border-radius:30px;background:{kit.brand};"
        "color:#fff;font-weight:700;font-size:36px;text-align:center;line-height:60px}"
        f".last{{font-size:48px;font-weight:700;color:{kit.brand}}}"
        f".url{{font-family:{kit.mono};font-size:76px;font-weight:700;white-space:nowrap}}"
        ".nw{white-space:nowrap}"
        "svg{display:block}"
    )
    mark = (
        '<svg viewBox="0 0 512 512" width="72" height="72" aria-hidden="true">'
        f'<path fill="#000" fill-rule="evenodd" d="{kit.mark_d}"/></svg>'
    )
    qr = (
        f'<svg viewBox="0 0 {total} {total}" width="640" height="640" '
        'shape-rendering="crispEdges" role="img" aria-label="QR code to moq1.dev/stand">'
        f'<rect width="{total}" height="{total}" fill="#fff"/>'
        f'<path fill="#000" d="{qrlib.to_path(kit._qr)}"/></svg>'
    )
    return (
        "<!doctype html>\n"
        '<html lang="en">\n<head>\n<meta charset="utf-8">\n'
        '<meta name="viewport" content="width=1920">\n'
        "<title>MOQ1.dev stand, tv page 1920 x 1080</title>\n"
        "<!-- generated by tools/stand/make_kit.py; do not edit by hand -->\n"
        f"<style>{css}</style>\n</head>\n<body>\n"
        f'<div class="l">\n<div class="head">{mark}<span class="name">MOQ1.dev</span>'
        '<span class="tag">MOQ: 1.</span></div>\n'
        f"<h1>{esc(HEADLINE)}</h1>\n<ol>{steps}</ol>\n"
        f'<div class="last">{esc(NO_ACCOUNT)}</div>\n</div>\n'
        f'<div class="r">\n{qr}\n<div class="url">{esc(STAND_SHORT)}</div>\n</div>\n'
        "</body>\n</html>\n"
    )


# ---------------------------------------------------------------------------
# driver

FILES: dict[str, Callable[[Kit], str]] = {
    "rollup.svg": rollup,
    "poster-a3.svg": poster_a3,
    "table-card-a5.svg": table_card,
    "stickers.svg": stickers,
    "sign-a4.svg": sign_a4,
    "tv-1920x1080.html": tv_html,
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
