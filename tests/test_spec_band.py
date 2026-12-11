"""band-qc-01: the merged spec covers the core wellness set; only hardware-day facts are verified"""

from __future__ import annotations

import copy
import re

import pytest
import yaml

from moq1.spec import find_root, load_device
from moq1.spec.validate import WELLNESS_FORBIDDEN, validate_path

DEVICE = "band-qc-01"

# Acceptance-criteria feature -> where the merged spec describes it.
FEATURES = {
    "time-sync": ("commands", "set_time"),
    "battery": ("commands", "battery"),
    "firmware-version": ("commands", "firmware_version"),
    "find-device": ("commands", "find_device"),
    "heart-rate start": ("commands", "realtime_start"),
    "heart-rate stop": ("commands", "realtime_stop"),
    "steps history": ("commands", "steps_history"),
    "heart-rate history": ("commands", "heart_rate_history"),
    "sleep sync": ("commands", "sleep_history"),
    "hrv": ("commands", "hrv_history"),
    "spo2": ("commands", "spo2_history"),
    "measurement notifications": ("notifications", "device_report"),
    "device-initiated reports": ("notifications", "device_report"),
}


@pytest.fixture(scope="module")
def spec():
    return load_device(DEVICE)


def test_band_validates_clean():
    root = find_root()
    path = root / "devices" / "band" / DEVICE / "device.yaml"
    assert validate_path(path, root) == []


@pytest.mark.parametrize("feature", sorted(FEATURES))
def test_core_feature_is_described(spec, feature):
    section, name = FEATURES[feature]
    assert name in {e["name"] for e in spec[section]}


def test_temperature_is_a_documented_gap_with_a_known_report_type(spec):
    assert any(g["topic"] == "temperature" for g in spec["gaps"])
    report = next(n for n in spec["notifications"] if n["name"] == "device_report")
    kind = next(p for p in report["response"]["packets"] if p["kind"] == "temperature")
    # the report kind is named in vendor SDKs (vendor-doc) but its fields are still undocumented
    assert kind["confidence"] == "vendor-doc" and kind["fields"] == []


def test_every_declared_feature_has_a_command_or_gap(spec):
    assert set(spec["features"]) == {
        "time-sync", "battery", "firmware-version", "find-device", "heart-rate", "hrv",
        "spo2", "stress", "goals", "user-profile", "menstruation", "steps", "sleep",
        "temperature",
    }  # fmt: skip


def test_only_what_hardware_day_proved_is_verified(spec):
    by_name = {c["name"]: c for c in spec["commands"]}
    # proven on 2026-12-11
    for name in (
        "battery",
        "firmware_version",
        "hardware_version",
        "sleep_history",
        "spo2_history",
    ):
        assert by_name[name]["confidence"] == "verified", name
    # not proven: live heart rate, the clock, the light, find-device
    for name in ("realtime_start", "set_time", "blink", "find_device"):
        assert by_name[name]["confidence"] != "verified", name
    # every verification source is a hardware-day one
    kinds = {k: s["kind"] for k, s in spec["sources"].items() if s["kind"] == "verification"}
    assert set(kinds) <= {"hardware-day", "hardware-day-sessions", "verification-2026-12-11"}, kinds


def test_every_packet_command_has_a_hex_example(spec):
    for cmd in spec["commands"] + spec["notifications"]:
        if cmd.get("transport", "packet") == "packet":
            assert cmd.get("examples"), cmd["name"]


def test_band_summary_tags_the_medical_style_measures_as_estimates():
    root = find_root()
    text = (root / "devices" / "band" / DEVICE / "device.yaml").read_text(encoding="utf-8")
    assert "estimates, not medical readings" in text and "Wellness only" not in text
    hardware = (root / "devices" / "band" / DEVICE / "hardware.md").read_text(encoding="utf-8")
    # medical-style measures are listed as estimates and point to the measures page
    if WELLNESS_FORBIDDEN.search(hardware):
        assert "docs/measures.md" in hardware and "estimates, not medical" in hardware


# ---- big-data examples are decoded, not just parsed ---------------------------------------------


@pytest.fixture
def spec_text():
    root = find_root()
    return (root / "platforms" / "qc-wireless" / "platform.yaml").read_text(encoding="utf-8")


def _validate_platform_with(tmp_path, spec_text, old, new):
    """Copy the platform into a tree, change one string, validate."""
    assert old in spec_text
    pdir = tmp_path / "platforms" / "qc-wireless"
    pdir.mkdir(parents=True)
    (tmp_path / "devices").mkdir()
    (pdir / "platform.yaml").write_text(spec_text.replace(old, new, 1), encoding="utf-8")
    return validate_path(pdir / "platform.yaml", tmp_path)


SLEEP = "BC 27 0F 00 DD B8 01 00 0C 64 05 A4 01 02 3C 03 5A 04 3C 05 0A"


def test_sleep_example_decodes_and_catches_a_wrong_length(tmp_path, spec_text):
    issues = _validate_platform_with(tmp_path, spec_text, SLEEP, SLEEP.replace("0F 00", "10 00", 1))
    assert any("length field 'length' says 16" in i.message for i in issues), issues


def test_sleep_example_catches_an_unknown_stage(tmp_path, spec_text):
    bad = SLEEP.replace("02 3C", "09 3C")
    issues = _validate_platform_with(tmp_path, spec_text, SLEEP, bad)
    assert any("'stage'" in i.message and "value 9" in i.message for i in issues), issues


def test_sleep_example_catches_a_record_size_that_overruns(tmp_path, spec_text):
    bad = SLEEP.replace("00 0C 64", "00 20 64")
    issues = _validate_platform_with(tmp_path, spec_text, SLEEP, bad)
    assert issues and any("record" in i.message or "length_from" in i.message for i in issues)


def test_spo2_example_catches_a_short_block(tmp_path, spec_text):
    match = re.search(r'response: \["(BC 2A 31 00 21 A1 01[^"]*)"\]', spec_text)
    good = match.group(1)
    # Drop the last hour pair and set the length field to match (47 = 0x2F), so only the
    # short block can be what fails.
    bad = good[:-6].replace("31 00", "2F 00", 1)
    issues = _validate_platform_with(tmp_path, spec_text, good, bad)
    assert any("record 0 is 49 byte(s) but only 47 are left" in i.message for i in issues), issues
    assert not any("length field" in i.message for i in issues), issues


def test_spo2_example_catches_a_data_id_mismatch(tmp_path, spec_text):
    good = "BC 2A 31 00 21 A1 01"
    issues = _validate_platform_with(tmp_path, spec_text, good, "BC 27 31 00 21 A1 01")
    assert any("data id is 0x27 but the subcommand is 0x2A" in i.message for i in issues), issues


def test_device_report_example_picks_the_kind_by_match(tmp_path, spec_text):
    good = "73 0C 50 01 00 00 00 00 00 00 00 00 00 00 00 D0"
    bad = "73 0C 65 01 00 00 00 00 00 00 00 00 00 00 00 EB"  # 101 percent, checksum right
    issues = _validate_platform_with(tmp_path, spec_text, good, bad)
    assert any("'level'" in i.message and "0..100" in i.message for i in issues), issues


def test_yaml_roundtrip_keeps_number_keys():
    spec = load_device(DEVICE)
    clone = yaml.safe_load(yaml.safe_dump(copy.deepcopy(spec)))
    assert clone["commands"] == spec["commands"]
