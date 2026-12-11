"""What the twin advertises: built from the spec, the same for the loopback client and the
android emulator bridge. No radio, no bumble."""

from __future__ import annotations

import asyncio
import json

import pytest

from moq1.cli import main
from moq1.device import advert
from moq1.device.ble import BleError
from moq1.device.loopback import LoopbackBleClient
from moq1.device.session import DeviceSession
from moq1.spec import advertising, load_device

BAND = load_device("band-qc-01")
RING = load_device("ring-qc-01")


def parse_records(data: bytes) -> dict[int, bytes]:
    out, i = {}, 0
    while i < len(data):
        n = data[i]
        out[data[i + 1]] = data[i + 2 : i + 1 + n]
        i += 1 + n
    assert i == len(data)
    return out


@pytest.mark.parametrize("spec, category", [(BAND, "band"), (RING, "ring")])
def test_advertising_data_is_built_from_the_spec(spec, category):
    device_id = spec["id"]
    address = advert.stable_address(device_id)
    data = advert.advertising_data(spec, device_id, address)
    assert len(data) <= 31
    records = parse_records(data)
    assert records[advert.AD_FLAGS] == bytes([0x06])
    # the category's 16-bit service, little endian
    uuid = advertising.category_service(spec, category)
    assert records[advert.AD_COMPLETE_16BIT_SERVICES] == bytes.fromhex(uuid[4:8])[::-1]
    # manufacturer data: company id little endian, then the spec's prefix, 4 bytes, address tail
    rule = advertising.rules(spec).manufacturer[0]
    mfr = records[advert.AD_MANUFACTURER]
    assert mfr[:2] == rule.company_id.to_bytes(2, "little")
    assert mfr[2 : 2 + len(rule.prefix)] == rule.prefix
    assert len(mfr) == 2 + len(rule.prefix) + 6
    assert mfr[-2:] == bytes.fromhex(address.replace(":", ""))[-2:]
    # the 128-bit platform service is not advertised
    assert 0x07 not in records and 0x06 not in records


def test_advertising_data_is_deterministic_and_differs_per_device():
    a = advert.advertising_data(BAND, "band-qc-01")
    assert a == advert.advertising_data(BAND, "band-qc-01")
    assert a != advert.advertising_data(RING, "ring-qc-01")


def test_advertising_data_classifies_back_to_its_category():
    for spec, category in ((BAND, "band"), (RING, "ring")):
        records = parse_records(advert.advertising_data(spec, spec["id"]))
        mfr = records[advert.AD_MANUFACTURER]
        uuid16 = int.from_bytes(records[advert.AD_COMPLETE_16BIT_SERVICES], "little")
        hit = advertising.classify(
            spec,
            [f"0000{uuid16:04x}-0000-1000-8000-00805f9b34fb"],
            {int.from_bytes(mfr[:2], "little"): mfr[2:]},
        )
        assert hit is not None and hit.category == category
        assert hit.by == ["manufacturer_data", "category_service"]


def test_address_tail_is_the_last_two_bytes():
    assert advert.address_tail("C3:D8:7A:E0:AB:22") == bytes.fromhex("AB22")


def test_spec_without_advertising_section_still_advertises_flags():
    spec = {k: v for k, v in BAND.items() if k != "advertising"}
    assert advert.manufacturer_data(spec, "x") == {}
    assert parse_records(advert.advertising_data(spec, "x")) == {advert.AD_FLAGS: b"\x06"}


def test_a_non_16bit_category_service_is_refused():
    spec = {**BAND, "advertising": {"services": [{"uuid": "6e40fff0", "category": "band"}]}}
    with pytest.raises(ValueError, match="16-bit"):
        advert.advertising_data(spec, "x")


@pytest.mark.parametrize("spec, category", [(BAND, "band"), (RING, "ring")])
def test_loopback_scan_carries_manufacturer_data_and_the_category_service(spec, category):
    found = asyncio.run(LoopbackBleClient(spec).scan(1, None))[0]
    uuid = advertising.category_service(spec, category)
    assert found.service_uuids == [uuid]  # real units do not advertise the platform service
    rule = advertising.rules(spec).manufacturer[0]
    payload = found.manufacturer_data[rule.company_id]
    assert payload.startswith(rule.prefix) and len(payload) == len(rule.prefix) + 6
    assert payload == advert.manufacturer_data(spec, spec["id"])[rule.company_id]
    # ends in the last two bytes of the address the android bridge would use
    assert payload[-2:] == bytes.fromhex(advert.stable_address(spec["id"]).replace(":", ""))[-2:]


@pytest.mark.parametrize("spec, category", [(BAND, "band"), (RING, "ring")])
def test_session_classifies_the_loopback_twin(spec, category, tmp_path):
    async def body():
        s = DeviceSession(LoopbackBleClient(spec), spec, tmp_path)
        (found,) = await s.scan(1)
        assert found.category == category and found.matches
        assert found.matched_by == ["manufacturer_data", "category_service"]

    asyncio.run(body())


def test_cli_scan_sim_marks_matches_and_category(capsys):
    assert main(["device", "scan", "--sim"]) == 0
    text = capsys.readouterr().out
    assert "[band]" in text and "advertising rules" in text
    assert main(["device", "scan", "--sim", "--device", "ring-qc-01", "--json"]) == 0
    data = json.loads(capsys.readouterr().out)
    (dev,) = data["devices"]
    assert dev["category"] == "ring" and dev["matched_by"] == [
        "manufacturer_data",
        "category_service",
    ]
    # a device of the family shows its friendly name, never the advertised one
    assert dev["name"] == "moq1 ring" and "simulated" not in json.dumps(dev["name"])
    assert "handle" not in dev


def test_cli_connect_sim_by_name_and_a_wrong_name(capsys, tmp_path):
    base = ["device", "connect", "--sim", "--json", "--capture-dir", str(tmp_path)]
    assert main([*base, "--name", "BAND-QC-01 (SIMULATED)"]) == 0
    assert json.loads(capsys.readouterr().out)["address"] == "SIM-band-qc-01"

    # with --sim, --name also renames the twin, so a wrong name needs the session directly
    async def wrong_name():
        s = DeviceSession(LoopbackBleClient(BAND), BAND, tmp_path)
        with pytest.raises(BleError, match="no device named"):
            await s.connect(None, 1, name="nobody")

    asyncio.run(wrong_name())
    assert main([*base, "--address", "elsewhere"]) == 3
    assert "not seen in the scan just made" in capsys.readouterr().err
