"""Tests for tools/stand/make_kit.py: the print-ready SVGs stay in step with the generator."""

from __future__ import annotations

import importlib.util
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location(
    "stand_kit", ROOT / "tools" / "stand" / "make_kit.py"
)
kit = importlib.util.module_from_spec(_spec)
sys.modules["stand_kit"] = kit
_spec.loader.exec_module(kit)

SIZES = {
    "rollup.svg": ("850mm", "2000mm"),
    "poster-a3.svg": ("297mm", "420mm"),
    "table-card-a5.svg": ("210mm", "148mm"),
    "stickers.svg": ("210mm", "297mm"),
    "sign-a4.svg": ("210mm", "297mm"),
}
TV = "tv-1920x1080.html"
HEADLINE = "take a photo of this (or scan the QR) and send it to your agent"
URL = "https://moq1.dev/stand"


def test_committed_files_are_current():
    assert kit.check(kit.OUT_DIR) == []
    assert kit.main(["--check"]) == 0


def test_check_fails_when_a_file_is_stale_or_missing(tmp_path):
    kit.write(tmp_path)
    assert kit.check(tmp_path) == []
    (tmp_path / "rollup.svg").write_text("old", encoding="utf-8")
    (tmp_path / "stickers.svg").unlink()
    assert sorted(kit.check(tmp_path)) == ["rollup.svg", "stickers.svg"]
    assert kit.main(["--check", "--out", str(tmp_path)]) == 1


def test_no_footer_lines_and_the_new_stand_line():
    assert kit.CHALLENGE.endswith("a real band or ring, here.")
    for name, svg in kit.build_all().items():
        assert "wellness" not in svg, name
        assert "4 languages" not in svg, name


def test_output_is_deterministic():
    assert kit.build_all() == kit.build_all()


@pytest.mark.parametrize("name", sorted(SIZES))
def test_svg_is_valid_with_exact_paper_size(name):
    text = (kit.OUT_DIR / name).read_text(encoding="utf-8")
    root = ET.fromstring(text.encode("utf-8"))
    w, h = SIZES[name]
    assert root.get("width") == w and root.get("height") == h
    vb = root.get("viewBox").split()
    assert vb[2] == w[:-2] and vb[3] == h[:-2]  # the viewBox is in mm
    assert "href" not in text and "<image" not in text  # self-contained: nothing linked
    assert "@font-face" not in text and "base64" not in text  # no embedded fonts or images
    assert 'shape-rendering="crispEdges"' in text


def test_mark_is_inlined_and_qr_is_present():
    text = (kit.OUT_DIR / "poster-a3.svg").read_text(encoding="utf-8")
    assert kit.mark_path_data() in text
    assert text.count('shape-rendering="crispEdges"') == 1  # one QR on the poster
    assert (kit.OUT_DIR / "stickers.svg").read_text().count('shape-rendering="crispEdges"') == 8


def test_text_is_lowercase_house_style():
    allowed = re.compile(r"MOQ1\.dev|MOQ1|MOQ: 1\.|EN|PT|ES|FR|QR|A3|A4|A5")
    for name in SIZES:
        root = ET.fromstring((kit.OUT_DIR / name).read_bytes())
        for el in root.iter():
            if el.tag.endswith("text") or el.tag.endswith("title"):
                s = "".join(el.itertext())
                assert allowed.sub("", s) == allowed.sub("", s).lower(), (name, s)


def test_no_public_naming_or_banned_words():
    for name in SIZES:
        text = (kit.OUT_DIR / name).read_text(encoding="utf-8").lower()
        assert not re.search(r"moq1-\d+", text)
        for banned in ("blood pressure", "glucose", "diagnos"):
            assert banned not in text


def test_rollup_keeps_the_bottom_free():
    text = (kit.OUT_DIR / "rollup.svg").read_text(encoding="utf-8")
    assert "bottom 150 mm is kept free" in text
    limit = 2000 - 150
    for m in re.finditer(r'<text x="[\d.]+" y="([\d.]+)"', text):
        assert float(m.group(1)) <= limit
    for m in re.finditer(r'translate\([\d.]+ ([\d.]+)\) scale\(([\d.]+)\)" shape', text):
        assert float(m.group(1)) + 33 * float(m.group(2)) <= limit


def _qr_module_sizes(name: str) -> list[float]:
    """Millimetres per QR module, from each QR group's scale (the viewBox is in mm)."""
    text = (kit.OUT_DIR / name).read_text(encoding="utf-8")
    return [
        float(m.group(1))
        for m in re.finditer(r'translate\([\d.]+ [\d.]+\) scale\(([\d.]+)\)" shape-rendering', text)
    ]


def test_every_qr_module_is_at_least_0_4_mm():
    for name in SIZES:
        sizes = _qr_module_sizes(name)
        assert sizes, name
        assert min(sizes) >= 0.40, (name, min(sizes))
    assert len(_qr_module_sizes("stickers.svg")) == 8
    for name in ("rollup.svg", "poster-a3.svg", "table-card-a5.svg", "sign-a4.svg"):
        assert min(_qr_module_sizes(name)) >= 1.0, name


def test_small_sticker_qr_fits_inside_its_sticker():
    text = (kit.OUT_DIR / "stickers.svg").read_text(encoding="utf-8")
    # a 14 mm square (with its quiet zone, 33 modules) on a 15 mm tall sticker
    assert text.count("scale(0.42)") == 4


# ---------------------------------------------------------------------------
# a QR decoder, to read back what each file really draws (error correction is not applied: the
# matrices are clean; the data codewords, terminator and padding are checked)

_FILES_WITH_QR = [*SIZES, TV]
_QR_RE = re.compile(
    r'<rect width="(\d+)" height="\d+" fill="#fff"/><path fill="#000" d="([^"]+)"/>'
)
_FORMAT_ECL = {1: "L", 0: "M", 3: "Q", 2: "H"}
_MASK_FNS = (
    lambda x, y: (x + y) % 2 == 0,
    lambda x, y: y % 2 == 0,
    lambda x, y: x % 3 == 0,
    lambda x, y: (x + y) % 3 == 0,
    lambda x, y: (x // 3 + y // 2) % 2 == 0,
    lambda x, y: x * y % 2 + x * y % 3 == 0,
    lambda x, y: (x * y % 2 + x * y % 3) % 2 == 0,
    lambda x, y: ((x + y) % 2 + x * y % 3) % 2 == 0,
)


def _read_matrices(name: str) -> list[list[list[bool]]]:
    """Every QR drawn in a file, as a grid (quiet zone cut off), from its path data."""
    text = (kit.OUT_DIR / name).read_text(encoding="utf-8")
    grids = []
    for m in _QR_RE.finditer(text):
        total = int(m.group(1))
        size = total - 8
        grid = [[False] * size for _ in range(size)]
        pos = 0
        for rm in re.finditer(r"M(\d+) (\d+)h(\d+)v1h-\3z", m.group(2)):
            x, y, run = (int(rm.group(i)) for i in (1, 2, 3))
            for i in range(run):
                grid[y - 4][x - 4 + i] = True
            pos = rm.end()
        assert pos == len(m.group(2)), "path data holds something other than module runs"
        grids.append(grid)
    return grids


def _function_modules(version: int) -> set[tuple[int, int]]:
    size = 4 * version + 17
    fn: set[tuple[int, int]] = set()
    for i in range(size):  # timing
        fn.add((6, i))
        fn.add((i, 6))
    # finders with their separators and the format areas: 9 x 9 top left, 8 wide or 8 tall at the
    # other two corners (the format bits run along row 8 and column 8)
    corners = (
        (range(0, 9), range(0, 9)),
        (range(size - 8, size), range(0, 9)),
        (range(0, 9), range(size - 8, size)),
    )
    for xs, ys in corners:
        for x in xs:
            for y in ys:
                fn.add((x, y))
    assert version < 7, "version information is not handled here"
    if version >= 2:  # versions 2 to 6 have one alignment pattern, bottom right
        c = 4 * version + 10
        for dy in range(-2, 3):
            for dx in range(-2, 3):
                fn.add((c + dx, c + dy))
    return fn


def decode_qr(grid: list[list[bool]]) -> str:
    size = len(grid)
    version = (size - 17) // 4

    def at(x: int, y: int) -> int:
        return int(grid[y][x])

    # format information, first copy: 15 bits, xor 0x5412
    bits = 0
    for i in range(15):
        if i < 6:
            x, y = 8, i
        elif i == 6:
            x, y = 8, 7
        elif i == 7:
            x, y = 8, 8
        elif i == 8:
            x, y = 7, 8
        else:
            x, y = 14 - i, 8
        bits |= at(x, y) << i
    # the second copy must agree
    bits2 = 0
    for i in range(8):
        bits2 |= at(size - 1 - i, 8) << i
    for i in range(8, 15):
        bits2 |= at(8, size - 15 + i) << i
    assert bits == bits2
    data = (bits ^ 0x5412) >> 10
    ecl, mask = _FORMAT_ECL[data >> 3], data & 7
    assert ecl == "M"

    # zigzag read of the non-function modules, unmasked
    fn = _function_modules(version)
    stream: list[int] = []
    right = size - 1
    upward = True
    while right > 0:
        if right == 6:
            right = 5
        ys = range(size - 1, -1, -1) if upward else range(size)
        for y in ys:
            for x in (right, right - 1):
                if (x, y) not in fn:
                    stream.append(at(x, y) ^ int(_MASK_FNS[mask](x, y)))
        upward = not upward
        right -= 2
    total = qrlib.num_raw_data_modules(version) // 8
    assert len(stream) >= total * 8 and not any(stream[total * 8 :])  # only remainder bits left
    words = [int("".join(map(str, stream[i : i + 8])), 2) for i in range(0, total * 8, 8)]

    # de-interleave the blocks, keep the data codewords
    nb = qrlib.NUM_BLOCKS[ecl][version - 1]
    ecc = qrlib.ECC_CODEWORDS_PER_BLOCK[ecl][version - 1]
    num_short = nb - total % nb
    short_len = total // nb
    lens = [short_len - ecc + (0 if j < num_short else 1) for j in range(nb)]
    blocks: list[list[int]] = [[] for _ in range(nb)]
    k = 0
    for pos in range(max(lens)):
        for j in range(nb):
            if pos < lens[j]:
                blocks[j].append(words[k])
                k += 1
    codewords = [w for b in blocks for w in b]
    assert len(codewords) == qrlib.num_data_codewords(version, ecl)

    # byte mode: 0100, 8-bit count, bytes, terminator, zero fill, then ec 11 padding bytes
    bitstr = "".join(f"{w:08b}" for w in codewords)
    assert bitstr[:4] == "0100"
    count = int(bitstr[4:12], 2)
    payload = bytes(int(bitstr[12 + 8 * i : 20 + 8 * i], 2) for i in range(count))
    rest = bitstr[12 + 8 * count :]
    term = rest[: min(4, len(rest))]
    assert term == "0" * len(term)
    rest = rest[len(term) :]
    pad_bits = len(rest) % 8
    assert rest[:pad_bits] == "0" * pad_bits
    pads = [int(rest[i : i + 8], 2) for i in range(pad_bits, len(rest), 8)]
    assert pads == [(0xEC, 0x11)[i % 2] for i in range(len(pads))]
    return payload.decode("utf-8")


qrlib = kit.qrlib


@pytest.mark.parametrize("name", _FILES_WITH_QR)
def test_every_qr_drawn_in_a_file_decodes_to_the_stand_address(name):
    grids = _read_matrices(name)
    assert len(grids) == (8 if name == "stickers.svg" else 1), name
    for grid in grids:
        assert decode_qr(grid) == URL


def test_the_decoder_rejects_a_wrong_matrix():
    grid = _read_matrices("sign-a4.svg")[0]
    flipped = [row[:] for row in grid]
    flipped[24][24] = not flipped[24][24]  # the first data module: the mode nibble breaks
    with pytest.raises(AssertionError):
        decode_qr(flipped)
    flipped = [row[:] for row in grid]
    flipped[8][8] = not flipped[8][8]  # a format bit: the two copies disagree
    with pytest.raises(AssertionError):
        decode_qr(flipped)


def _svg_text(name: str) -> str:
    root = ET.fromstring((kit.OUT_DIR / name).read_bytes())
    out = []
    for el in root.iter():
        if el.tag.endswith("text"):
            spans = [" ".join((t.text or "").split()) for t in el if t.tag.endswith("tspan")]
            out.append(" ".join(spans) if spans else "".join(el.itertext()))
    return " | ".join(out)


def test_sign_has_the_headline_address_steps_and_last_line():
    text = _svg_text("sign-a4.svg")
    for needle in (
        HEADLINE,
        "moq1.dev/stand",
        "take a photo or scan the QR",
        "send it to your agent",
        "your agent builds your app and connects it to band 1, band 2, ring 1 or ring 2",
        "no account, no app store",
        "MOQ1.dev",
    ):
        assert needle in text, needle
    # the address is plain text, big: at least 15 mm tall letters (a mono cap is about 0.73 em)
    m = re.search(
        r'font-size="([\d.]+)"[^>]*>(?:<tspan[^>]*>)moq1\.dev/stand',
        (kit.OUT_DIR / "sign-a4.svg").read_text(encoding="utf-8"),
    )
    assert m and float(m.group(1)) * 0.73 >= 15
    # the QR is large, quiet zone kept: 84 mm over 33 modules
    assert min(_qr_module_sizes("sign-a4.svg")) >= 2.0


def test_sign_fits_the_page():
    svg = (kit.OUT_DIR / "sign-a4.svg").read_text(encoding="utf-8")
    for m in re.finditer(r'<text x="([\d.]+)" y="([\d.]+)"', svg):
        assert 0 <= float(m.group(2)) <= 297 - 10
    for m in re.finditer(r'translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)" shape', svg):
        x, y, s = (float(m.group(i)) for i in (1, 2, 3))
        assert x >= 10 and x + 33 * s <= 210 - 10 and y + 33 * s <= 297 - 10


def test_tv_page_is_1920_by_1080_and_self_contained():
    html = (kit.OUT_DIR / TV).read_text(encoding="utf-8")
    assert "width:1920px" in html and "height:1080px" in html
    assert "width=1920" in html
    # nothing is requested: no links, no scripts, no images, no web fonts
    for bad in ("<script", "<link", "<img", "@import", "@font-face", "url(", "src=", "href="):
        assert bad not in html, bad
    # the only address in the file is the QR's target
    assert set(re.findall(r"https?://[^\s\"'<>)]+", html)) <= {URL}
    plain = re.sub(r"<[^>]+>", "", html.split("<body>", 1)[1])
    for needle in (
        HEADLINE,
        "moq1.dev/stand",
        "take a photo or scan the QR",
        "send it to your agent",
        "your agent builds your app and connects it to band 1, band 2, ring 1 or ring 2",
        "no account, no app store",
    ):
        assert needle in plain, needle
    assert kit.mark_path_data() in html


def test_tv_text_is_lowercase_house_style():
    html = (kit.OUT_DIR / TV).read_text(encoding="utf-8")
    plain = re.sub(r"<[^>]+>", "", html.split("<body>", 1)[1])
    allowed = re.compile(r"MOQ1\.dev|MOQ: 1\.|QR")
    s = allowed.sub("", plain)
    assert s == s.lower()
    assert "wellness" not in html


def test_new_files_are_covered_by_check_and_listed_in_the_docs():
    assert {"sign-a4.svg", TV} <= set(kit.build_all())
    assert (kit.OUT_DIR / "sign-a4.svg").is_file() and (kit.OUT_DIR / TV).is_file()
    readme = (kit.OUT_DIR / "README.md").read_text(encoding="utf-8")
    assert "sign-a4.svg" in readme and TV in readme


def test_check_notices_a_stale_new_file(tmp_path):
    kit.write(tmp_path)
    (tmp_path / TV).write_text("old", encoding="utf-8")
    (tmp_path / "sign-a4.svg").unlink()
    assert sorted(kit.check(tmp_path)) == ["sign-a4.svg", TV]


def test_pdf_step_writes_the_tv_png_name():
    script = (ROOT / "tools" / "stand" / "print_pdf.mjs").read_text(encoding="utf-8")
    assert "tv-" in script and ".png" in script and "viewport" in script


def test_headline_leads_every_printed_piece():
    for name in ("rollup.svg", "poster-a3.svg", "table-card-a5.svg", "sign-a4.svg"):
        assert HEADLINE in _svg_text(name), name
    assert "scan me, send it" in _svg_text("stickers.svg")


def test_sticker_sheet_has_four_big_and_four_small():
    text = (kit.OUT_DIR / "stickers.svg").read_text(encoding="utf-8")
    for word in ("band", "ring"):  # two devices each, a big and a small sticker per device
        assert text.count(f">{word} </tspan>") == 4
    for num in ("1", "2"):
        assert text.count(f">{num}</tspan>") == 4
    assert text.count('width="50" height="30"') == 4
    assert text.count('width="25" height="15"') == 4
