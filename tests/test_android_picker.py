"""The android picker's strings (four languages) and the emulator checks' tie to them."""

from __future__ import annotations

import importlib.util
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "apps" / "whitelabel-android"
RES = APP / "app" / "src" / "main" / "res"
LANGUAGES = ["values", "values-pt-rBR", "values-es", "values-fr"]
KEYS = [
    "picker_show_all",
    "picker_only_band",
    "picker_only_ring",
    "picker_only_device",
    "picker_held_connected",
    "picker_held_paired",
    "picker_empty_band",
    "picker_empty_ring",
    "picker_empty_device",
]
STRING = re.compile(r'<string name="([^"]+)"[^>]*>(.*?)</string>', re.DOTALL)


def _strings(folder: str) -> dict[str, str]:
    return dict(STRING.findall((RES / folder / "strings.xml").read_text(encoding="utf-8")))


@pytest.mark.parametrize("folder", LANGUAGES)
def test_every_picker_string_exists_in_every_language(folder):
    strings = _strings(folder)
    for key in KEYS:
        assert strings.get(key), f"{key} missing in {folder}"


@pytest.mark.parametrize("folder", LANGUAGES)
def test_picker_prose_is_lowercase(folder):
    strings = _strings(folder)
    for key in KEYS:
        text = strings[key].replace("\\'", "'")
        assert text == text.lower(), f"{key} in {folder} is not lowercase"


@pytest.mark.parametrize("folder", LANGUAGES)
def test_the_empty_hints_say_what_to_do(folder):
    strings = _strings(folder)
    # the three wordings differ only in the device they name
    assert len({strings[k] for k in KEYS if k.startswith("picker_empty_")}) == 3
    assert "mac" in strings["picker_empty_band"] and "bluetooth" in strings["picker_empty_band"]


@pytest.mark.parametrize("folder", LANGUAGES)
def test_no_real_band_text_in_any_language(folder):
    # the text follows the chosen device or says "real device": never a fixed "real band"
    text = (RES / folder / "strings.xml").read_text(encoding="utf-8").lower()
    assert "real band" not in text and "real ring" not in text
    assert "pulseira ou anel real" not in text and "pulsera o anillo real" not in text
    assert "bracelet ou un anneau réel" not in text


def test_the_emulator_check_taps_the_escape_hatch_by_its_english_text():
    spec = importlib.util.spec_from_file_location("wl_emulator_check", APP / "emulator_check.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert _strings("values")["picker_show_all"] == module.SHOW_ALL
    assert module.APP_KIND == "band"  # the default config's device is band-qc-01


def test_the_sample_check_passes_the_kind_of_the_twin():
    spec = importlib.util.spec_from_file_location(
        "sample_emulator_check", ROOT / "apps" / "android-sample" / "emulator_check.py"
    )
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    assert module.kind_of("ring-qc-01") == "ring"
    assert module.kind_of("band-qc-01") == "band"
