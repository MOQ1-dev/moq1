"""The emulator check script: its setup errors and log parsing (no emulator needed)."""

from __future__ import annotations

import importlib.util
import json
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "apps" / "android-sample" / "emulator_check.py"


@pytest.fixture(scope="module")
def check():
    spec = importlib.util.spec_from_file_location("emulator_check", SCRIPT)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_no_adb_is_a_setup_error(check, monkeypatch, capsys):
    monkeypatch.setattr(check.shutil, "which", lambda name: None)
    assert check.main(["--json"]) == 2
    out = json.loads(capsys.readouterr().out)
    assert out["ok"] is False and "adb not found" in out["error"]


def test_missing_apk_is_a_setup_error(check, monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(check, "check_emulator", lambda: None)
    assert check.main(["--apk", str(tmp_path / "none.apk")]) == 2
    assert "assembleDebug" in capsys.readouterr().err


def test_log_patterns_match_the_sample_log_lines(check):
    # the formats MainActivity.kt logs; the check greps these
    kotlin = (ROOT / "apps" / "android-sample").rglob("MainActivity.kt")
    source = next(kotlin).read_text(encoding="utf-8")
    for fragment in ("found name=", "battery level=", "heart_rate bpm=", '"connected"'):
        assert fragment in source
    assert check.FOUND.search("found name=band-qc-01 (simulated) address=C3:D8:7A:E0:AB:22")
    m = check.BATTERY.search("battery level=85 charging=false")
    assert m and m.group("level") == "85"
    m = check.HEART.search("heart_rate bpm=128")
    assert m and m.group("bpm") == "128"
