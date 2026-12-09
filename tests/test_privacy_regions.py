"""The generated privacy regions file the apps read: fresh, well formed, strict where unknown."""

from __future__ import annotations

import json
import subprocess
import sys

from moq1 import compliance
from moq1.spec import find_root

ROOT = find_root()
FILE = ROOT / compliance.REGIONS_FILE
DEFAULT_KEYS = [
    "sharing",
    "consent",
    "export",
    "delete",
    "rights_response_days",
    "min_age",
    "notice_languages",
]


def test_committed_file_equals_fresh_generation():
    assert FILE.read_text(encoding="utf-8") == compliance.app_regions_text(ROOT)


def test_check_script_passes():
    r = subprocess.run(
        [sys.executable, str(ROOT / "tools" / "gen_privacy_regions.py"), "--check"],
        capture_output=True,
        text=True,
    )
    assert r.returncode == 0, r.stderr


def test_region_ids_unique_and_in_checklist_order():
    data = json.loads(FILE.read_text(encoding="utf-8"))
    ids = [r["id"] for r in data["regions"]]
    assert len(ids) == len(set(ids))
    assert ids == compliance.region_ids(ROOT)
    assert "unknown" not in ids


def test_strictest_is_unknown_and_everyone_is_private_by_default():
    data = json.loads(FILE.read_text(encoding="utf-8"))
    assert data["strictest"]["id"] == "unknown"
    assert data["strictest"]["regimes"] == []
    for entry in [data["strictest"], *data["regions"]]:
        d = entry["defaults"]
        assert list(d) == DEFAULT_KEYS
        assert d["sharing"] == "off" and d["consent"] == "explicit-opt-in"
        assert d["export"] is True and d["delete"] is True


def test_known_values_from_the_checklist():
    data = json.loads(FILE.read_text(encoding="utf-8"))
    by_id = {r["id"]: r["defaults"] for r in data["regions"]}
    assert data["strictest"]["defaults"]["rights_response_days"] == 30
    assert data["strictest"]["defaults"]["min_age"] == 16
    assert by_id["br"]["notice_languages"] == ["pt-BR"]
    assert by_id["cn"]["notice_languages"] == ["zh-CN"] and by_id["cn"]["min_age"] == 14
    assert by_id["us-wa"]["rights_response_days"] == 45
    assert by_id["us-ca"]["min_age"] == 16
    assert by_id["us"]["rights_response_days"] is None


def test_regimes_match_the_checklist_for_every_region():
    data = json.loads(FILE.read_text(encoding="utf-8"))
    for r in data["regions"]:
        expected = [g["id"] for g in compliance.checklist(r["id"], ROOT)["regimes"]]
        assert [g["id"] for g in r["regimes"]] == expected, r["id"]


def test_top_level_shape():
    data = json.loads(FILE.read_text(encoding="utf-8"))
    assert list(data)[:5] == [
        "schema",
        "source",
        "checklist_version",
        "last_checked",
        "disclaimer",
    ]
    assert data["schema"] == "moq1.privacy-regions.v1"
    assert data["source"] == "docs/compliance/checklist.yaml"
    assert set(data["regions"][0]["regimes"][0]) == {"id", "name", "page"}
