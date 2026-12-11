"""The android sample's Protocol.kt must agree with the merged spec: no byte is invented there."""

import re
from pathlib import Path

import pytest

from moq1.spec import load_device, load_spec

ROOT = Path(__file__).resolve().parent.parent
PROTOCOL_KT = (
    ROOT
    / "apps"
    / "android-sample"
    / "app"
    / "src"
    / "main"
    / "kotlin"
    / "dev"
    / "moq1"
    / "sample"
    / "Protocol.kt"
)
CONST = re.compile(r"^\s*const val ([A-Z0-9_]+) = (.+?)\s*$", re.MULTILINE)


def _constants() -> dict[str, str]:
    return {name: value.strip('"') for name, value in CONST.findall(PROTOCOL_KT.read_text())}


def _int(text: str) -> int:
    return int(text, 0)


@pytest.fixture(scope="module")
def spec():
    return load_device("band-qc-01")


@pytest.fixture(scope="module")
def consts():
    return _constants()


def _char_uuid(spec, service: str, characteristic: str) -> str:
    svc = next(s for s in spec["gatt"]["services"] if s["name"] == service)
    return next(c["uuid"] for c in svc["characteristics"] if c["name"] == characteristic).lower()


def _service_uuid(spec, service: str) -> str:
    return next(s["uuid"] for s in spec["gatt"]["services"] if s["name"] == service).lower()


def _command(spec, name: str) -> dict:
    return next(c for c in spec["commands"] if c["name"] == name)


def _enum_key(command: dict, field: str, label: str) -> int:
    f = next(f for f in command["request"]["fields"] if f["name"] == field)
    return next(int(k) for k, v in f["values"].items() if v == label)


def test_uuids_match_spec(spec, consts):
    assert consts["UART_SERVICE"] == _service_uuid(spec, "uart")
    assert consts["UART_WRITE"] == _char_uuid(spec, "uart", "write")
    assert consts["UART_NOTIFY"] == _char_uuid(spec, "uart", "notify")
    assert consts["DEVICE_INFORMATION_SERVICE"] == _service_uuid(spec, "device_information")
    assert consts["FIRMWARE_REVISION"] == _char_uuid(
        spec, "device_information", "firmware_revision"
    )


def test_advertising_constants_match_spec(consts):
    adv = load_spec(ROOT / "platforms" / "qc-wireless" / "platform.yaml")["advertising"]
    mfr = adv["manufacturer_data"][0]
    assert _int(consts["ADV_COMPANY_ID"]) == mfr["company_id"]
    prefix = bytes.fromhex(mfr["data_prefix"].replace(" ", ""))
    assert bytes([_int(consts["ADV_PREFIX_0"]), _int(consts["ADV_PREFIX_1"])]) == prefix
    by_category = {s["category"]: s["uuid"].lower() for s in adv["services"]}
    assert consts["ADV_SERVICE_BAND"] == by_category["band"]
    assert consts["ADV_SERVICE_RING"] == by_category["ring"]


def test_cccd_is_the_bluetooth_standard_descriptor(consts):
    assert consts["CCCD"] == "00002902-0000-1000-8000-00805f9b34fb"


def test_packet_length_matches_framing(spec, consts):
    framing = spec["framings"][spec["default_framing"]]
    assert _int(consts["PACKET_LENGTH"]) == framing["packet_length"]


def test_command_ids_match_spec(spec, consts):
    assert _int(consts["CMD_BATTERY"]) == _command(spec, "battery")["id"]
    assert _int(consts["CMD_REALTIME_START"]) == _command(spec, "realtime_start")["id"]


def test_error_flag_mask_matches_framing(spec, consts):
    framing = spec["framings"][spec["default_framing"]]
    assert _int(consts["ERROR_FLAG_MASK"]) == framing["error_flag"]["mask"]


def test_realtime_enums_match_spec(spec, consts):
    cmd = _command(spec, "realtime_start")
    assert _int(consts["DATA_TYPE_HEART_RATE"]) == _enum_key(cmd, "data_type", "heart_rate")
    assert _int(consts["ACTION_START"]) == _enum_key(cmd, "action", "start")
    assert _int(consts["ACTION_STOP"]) == _enum_key(cmd, "action", "stop")


def test_no_forbidden_topics_in_sample():
    text = " ".join(p.read_text().lower() for p in (ROOT / "apps" / "android-sample").rglob("*.kt"))
    assert "blood" not in text
