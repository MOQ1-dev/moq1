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
}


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
    for name in ("rollup.svg", "poster-a3.svg", "table-card-a5.svg"):
        assert min(_qr_module_sizes(name)) >= 1.0, name


def test_small_sticker_qr_fits_inside_its_sticker():
    text = (kit.OUT_DIR / "stickers.svg").read_text(encoding="utf-8")
    # a 14 mm square (with its quiet zone, 33 modules) on a 15 mm tall sticker
    assert text.count("scale(0.42)") == 4


def test_sticker_sheet_has_four_big_and_four_small():
    text = (kit.OUT_DIR / "stickers.svg").read_text(encoding="utf-8")
    for word in ("band", "ring"):  # two devices each, a big and a small sticker per device
        assert text.count(f">{word} </tspan>") == 4
    for num in ("1", "2"):
        assert text.count(f">{num}</tspan>") == 4
    assert text.count('width="50" height="30"') == 4
    assert text.count('width="25" height="15"') == 4
