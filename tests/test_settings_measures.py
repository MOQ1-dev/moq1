"""Settings that persist in the twin, the changes-device gate, and the measures catalogue."""

from __future__ import annotations

import json

import pytest
from conftest import ROOT

from moq1.core import Twin
from moq1.sdkgen.measures import load_definitions, measures_for
from moq1.spec import load_spec


def _send(twin: Twin, codec, request: bytes):
    return twin.handle_write(codec.char_uuid("uart.write"), request)


def _answer(twin: Twin, codec, command: str, values: dict):
    (out,) = _send(twin, codec, codec.encode_request(command, values))
    return codec.decode(out.data, "response").values


# --- settings persist


@pytest.mark.parametrize("command", ["spo2_settings", "stress_settings", "hrv_settings"])
def test_automatic_switch_persists(twin, codec, command):
    assert _answer(twin, codec, command, {"action": "write", "enabled": "on"})["enabled"] == "on"
    assert _answer(twin, codec, command, {"action": "read", "enabled": "off"})["enabled"] == "on"
    assert _answer(twin, codec, command, {"action": "write", "enabled": "off"})["enabled"] == "off"


def test_goals_persist(twin, codec):
    goals = {
        "action": "write",
        "steps": 12000,
        "calories": 400,
        "distance": 9000,
        "exercise_minutes": 45,
        "sleep_minutes": 480,
    }
    _answer(twin, codec, "goals", goals)
    back = _answer(twin, codec, "goals", {**goals, "action": "read"})
    assert back["steps"] == 12000 and back["sleep_minutes"] == 480
    assert twin.state.goals.steps == 12000


def test_menstruation_settings_persist(twin, codec):
    values = {
        name: 0
        for name in (
            "period_days",
            "cycle_days",
            "days_until_next",
            "reminder_1",
            "reminder_2",
            "reminder_hour",
            "reminder_minute",
        )
    }
    values |= {"action": "write", "enabled": True, "reminder_enabled": False}
    values |= {"period_days": 6, "cycle_days": 28}
    _answer(twin, codec, "menstruation_settings", values)
    back = _answer(twin, codec, "menstruation_settings", {**values, "action": "read"})
    assert back["period_days"] == 6 and back["cycle_days"] == 28 and back["enabled"] is True


def test_today_summary_matches_the_day_totals(twin, codec):
    from moq1.core.state import Slot

    slots = twin.state.day_slots(twin.state.today())
    slots[40] = Slot(steps=300, calories=10, distance=200)
    slots[41] = Slot(steps=100, calories=5, distance=60)
    got = _answer(twin, codec, "today_summary", {})
    assert got["total_steps"] == twin.state.steps == 400
    assert got["distance"] == 260
    assert got["activity_seconds"] == 1800


def test_stress_history_has_48_values(make_twin, codec):
    twin = make_twin(seeded=True)
    out = _send(twin, codec, codec.encode_request("stress_history", {}))
    assert out
    assert len(twin.state.day_stress(twin.state.today())) == 48


def test_factory_reset_clears_settings_and_drops_the_link(twin, codec):
    _answer(twin, codec, "stress_settings", {"action": "write", "enabled": "off"})
    assert twin.state.stress_auto is False
    assert _send(twin, codec, codec.encode_request("factory_reset", {})) == []
    assert twin.link_up is False and twin.events[-1].kind == "link_dropped"
    assert twin.state.stress_auto is True  # back to the twin's default
    twin.reconnect()
    back = _answer(twin, codec, "stress_settings", {"action": "read", "enabled": "off"})
    assert back["enabled"] == "on"


def test_set_time_answer_names_the_new_support_flags(codec):
    cmd = codec.command("set_time")
    names = {f["name"] for f in cmd["response"]["fields"]}
    assert {"supports_plate", "supports_menstruation", "screen_width", "max_contacts"} <= names


# --- the changes-device gate


def test_only_reboot_and_factory_reset_change_the_device(spec):
    marked = {c["name"] for c in spec["commands"] if c.get("changes_device")}
    assert marked == {"reboot", "factory_reset"}


def test_cli_refuses_a_changing_command_without_yes(capsys):
    from moq1.cli import main

    code = main(["device", "send", "factory_reset", "--sim", "--json"])
    assert code != 0
    assert "--yes" in capsys.readouterr().out + ""


def test_cli_sends_a_changing_command_with_yes(capsys):
    from moq1.cli import main

    assert main(["device", "send", "factory_reset", "--sim", "--yes", "--json"]) == 0
    capsys.readouterr()


BAD_FACTORY_RESET = "ff" + "00" * 15  # checksum should be ff, so it does not decode


def test_cli_refuses_a_bad_checksum_factory_reset_hex(capsys):
    from moq1.cli import main

    code = main(["device", "send", "--hex", BAD_FACTORY_RESET, "--sim", "--json"])
    assert code != 0
    assert "--yes" in capsys.readouterr().out


def test_cli_accepts_a_bad_checksum_factory_reset_hex_with_yes(capsys):
    from moq1.cli import main

    code = main(["device", "send", "--hex", BAD_FACTORY_RESET, "--sim", "--yes", "--json"])
    assert "--yes" not in capsys.readouterr().out
    assert code == 0


def test_mcp_guards_undecodable_raw_hex():
    from types import SimpleNamespace

    from moq1.core import Codec
    from moq1.mcp.tools import _changing_command

    spec = load_spec(ROOT / "devices" / "band" / "band-qc-01" / "device.yaml")
    box = SimpleNamespace(codec=Codec(spec))
    assert _changing_command(box, {"hex": BAD_FACTORY_RESET}) == "factory_reset"
    assert _changing_command(box, {"hex": "88" + "00" * 15}) == "reboot"
    assert _changing_command(box, {"hex": "03" + "00" * 15}) is None


def test_cli_settings_set_then_get_on_the_simulator(capsys):
    from moq1.cli import main

    assert main(["device", "settings", "set", "stress", "on", "--sim", "--json"]) == 0
    capsys.readouterr()
    assert main(["device", "settings", "get", "--sim", "--json"]) == 0
    json.loads(capsys.readouterr().out)


def test_mcp_changing_command_lookup():
    from types import SimpleNamespace

    from moq1.core import Codec
    from moq1.mcp.tools import _changing_command

    spec = load_spec(ROOT / "devices" / "band" / "band-qc-01" / "device.yaml")
    box = SimpleNamespace(codec=Codec(spec))
    assert _changing_command(box, {"command": "factory_reset"}) == "factory_reset"
    assert _changing_command(box, {"command": "battery"}) is None


# --- the measures catalogue


def test_catalogue_keys_are_unique_and_tagged():
    defs = load_definitions()
    assert {"heart_rate", "blood_pressure", "blood_sugar", "ecg", "menstruation"} <= set(defs)
    for key in ("blood_pressure", "blood_sugar", "lipids", "ecg", "menstruation"):
        assert defs[key]["default_enabled_in_apps"] is False, key


@pytest.mark.parametrize("path", ["band/band-qc-01", "ring/ring-qc-01"])
def test_measures_for_a_device_lists_supported_measures(path):
    spec = load_spec(ROOT / "devices" / path / "device.yaml")
    keys = [m["key"] for m in measures_for(spec)]
    assert "heart_rate" in keys and len(keys) == len(set(keys))
