"""The stand name map: stand/names.json, the python lookup, and the CLI and bridge using it.

Advertised names in these tests are made up (a made-up prefix and the real 4-hex suffixes)."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path

import pytest

from moq1.cli import main
from moq1.device.ble import Found
from moq1.device.loopback import LoopbackBleClient
from moq1.device.session import DeviceSession
from moq1.spec import load_device, names
from moq1.spec.loader import find_root

FILE = find_root() / "stand" / "names.json"


def cli(capsys, *argv):
    code = main(list(argv))
    return code, capsys.readouterr().out


def test_the_file_is_valid_and_has_the_agreed_rows():
    data = json.loads(FILE.read_text(encoding="utf-8"))
    assert names.validate(data) == []
    rows = {(d["suffix"], d["name"], d["category"]) for d in data["devices"]}
    assert rows == {
        ("AD96", "moq1 band 1", "band"),
        ("", "moq1 band 2", "band"),
        ("B65A", "moq1 ring 1", "ring"),
        ("35D2", "moq1 ring 2", "ring"),
    }


@pytest.mark.parametrize(
    "devices",
    [
        [{"suffix": "AD9", "name": "moq1 band 1", "category": "band"}],
        [{"suffix": "ZZZZ", "name": "moq1 band 1", "category": "band"}],
        [{"suffix": "AD96", "name": "band 1", "category": "band"}],
        [{"suffix": "AD96", "name": "moq1 Band 1", "category": "band"}],
        [{"suffix": "AD96", "name": "moq1 band 1", "category": "watch"}],
        [{"suffix": "AD96", "name": "moq1 band 1"}],
        [
            {"suffix": "AD96", "name": "moq1 band 1", "category": "band"},
            {"suffix": "ad96", "name": "moq1 band 2", "category": "band"},
        ],
    ],
)
def test_validation_catches_bad_rows(devices):
    assert names.validate({"devices": devices})


def test_validation_needs_the_devices_list():
    assert names.validate([]) and names.validate({"devices": "x"})


def test_known_suffixes_give_their_names_in_any_case():
    assert names.friendly_name("XX_AD96", "band") == "moq1 band 1"
    assert names.friendly_name("XX_ad96", "band") == "moq1 band 1"
    assert names.friendly_name("XX_B65A", "ring") == "moq1 ring 1"
    assert names.friendly_name("XX_35d2", "ring") == "moq1 ring 2"
    assert names.friendly_name("XX_35D2", None) == "moq1 ring 2"  # the map decides, not the advert


def test_unknown_devices_of_the_family_show_a_generic_name_with_the_suffix():
    assert names.friendly_name("XX_0F1E", "band") == "moq1 band · 0F1E"
    assert names.friendly_name("XX_0f1e", "ring") == "moq1 ring · 0F1E"
    assert names.friendly_name("XX_0F1E", None) == "moq1 device · 0F1E"
    assert names.friendly_name("XX_0F1E", "watch") == "moq1 device · 0F1E"


def test_no_suffix_means_no_friendly_name_but_never_the_advertised_name():
    assert names.friendly_name("something (simulated)", "band") is None
    assert names.friendly_name(None, "band") is None
    assert names.display_name("something (simulated)", "band") == "moq1 band"
    assert names.display_name(None, None) == "moq1 device"


def test_an_empty_slot_matches_nothing():
    # band 2 has no suffix yet: no advertised name maps to it, and the name selects nothing
    assert "moq1 band 2" not in {names.friendly_name(f"XX_{n:04X}", "band") for n in range(2000)}
    assert not names.selects("moq1 band 2", "XX_0F1E", "band")
    assert not names.selects("", "XX_0F1E", "band")


def test_selectors():
    adv = "XX_B65A"
    assert names.selects("moq1 ring 1", adv, "ring")
    assert names.selects("MOQ1 Ring 1", adv, "ring")
    assert names.selects("b65a", adv, "ring")
    assert names.selects(" B65A ", adv, "ring")
    assert names.selects("xx_b65a", adv, "ring")  # the advertised name still works
    assert not names.selects("moq1 ring 2", adv, "ring")
    assert not names.selects("moq1 ring", adv, "ring")
    assert names.selects("moq1 ring · 0F1E", "XX_0F1E", "ring")


def test_the_short_form_on_the_sticker_selects_like_the_full_name():
    ring, band = "XX_B65A", "XX_AD96"
    for selector in ("ring 1", "RING 1", " Ring  1 ", "\tring\n1", "moq1  ring 1"):
        assert names.selects(selector, ring, "ring"), selector
        assert not names.selects(selector, band, "band"), selector
        assert names.listed_category(selector) == "ring", selector
    for selector in ("band 1", "BAND 1", "  Band   1  "):
        assert names.selects(selector, band, "band"), selector
        assert not names.selects(selector, ring, "ring"), selector
        assert names.listed_category(selector) == "band", selector
    assert not names.selects("ring 2", ring, "ring")
    assert not names.selects("ring", ring, "ring")
    assert not names.selects("1", ring, "ring")
    assert names.listed_category("band 2") == "band"  # the empty slot still has a category
    assert names.listed_category("ring 3") is None
    assert names.listed_category("ring") is None


def test_the_short_form_also_selects_a_generic_name():
    for selector in ("ring · 0F1E", "RING  ·  0f1e", "moq1 ring · 0F1E"):
        assert names.selects(selector, "XX_0F1E", "ring"), selector
    assert not names.selects("band · 0F1E", "XX_0F1E", "ring")
    assert names.selects("device · 0F1E", "XX_0F1E", None)
    # the display label does not change
    assert names.friendly_name("XX_B65A", "ring") == "moq1 ring 1"


def test_a_missing_or_bad_map_falls_back_to_generic_names(tmp_path):
    assert names.load(tmp_path) == []
    (tmp_path / "stand").mkdir()
    (tmp_path / "stand" / "names.json").write_text("{not json", encoding="utf-8")
    other = tmp_path / "other"
    (other / "stand").mkdir(parents=True)
    (other / "stand" / "names.json").write_text('{"devices": [{"suffix": "x"}]}', encoding="utf-8")
    assert names.load(other) == []


def test_found_label_renames_the_family_only():
    family = Found(address="A", name="XX_AD96", rssi=-50, matches=True, category="band")
    assert family.label == "moq1 band 1" and family.to_dict()["name"] == "moq1 band 1"
    assert "XX_AD96" not in json.dumps(family.to_dict())
    held = Found(address="H", name="XX_0F1E", rssi=None, matches=True)
    assert held.label == "moq1 device · 0F1E"
    other = Found(address="O", name="Some Speaker", rssi=-60, matches=False)
    assert other.label == "Some Speaker"


# ----------------------------------------------------------------------------- the session


def _session(device: str, advertised: str, tmp_path: Path) -> DeviceSession:
    spec = load_device(device)
    return DeviceSession(LoopbackBleClient(spec, name=advertised), spec, tmp_path)


def test_scan_shows_friendly_names(tmp_path):
    async def body():
        s = _session("ring-qc-01", "XX_B65A", tmp_path)
        (found,) = await s.scan(1)
        assert found.name == "XX_B65A" and found.label == "moq1 ring 1"

    asyncio.run(body())


@pytest.mark.parametrize(
    "selector", ["moq1 ring 1", "MOQ1 RING 1", "ring 1", " RING  1 ", "b65a", "XX_B65A"]
)
def test_name_accepts_the_friendly_name_the_suffix_and_the_advertised_name(selector, tmp_path):
    async def body():
        s = _session("ring-qc-01", "XX_B65A", tmp_path)
        found = await s.connect(None, 1, name=selector)
        assert found.label == "moq1 ring 1"
        await s.disconnect()

    asyncio.run(body())


def test_a_ring_name_with_the_band_spec_says_which_device_to_pass(tmp_path):
    from moq1.device.ble import BleError

    assert names.listed_category("moq1 ring 1") == "ring"
    assert names.listed_category("ad96") == "band"
    assert names.listed_category("moq1 band 2") == "band"  # the empty slot still has a category
    assert names.listed_category("XX_B65A") is None  # an advertised name is not a listed name

    async def body():
        s = _session("band-qc-01", "XX_B65A", tmp_path)
        for selector in ("moq1 ring 1", "ring 1", " Ring  1 "):
            with pytest.raises(BleError, match="add --device ring-qc-01"):
                await s.connect(None, 1, name=selector)

    asyncio.run(body())


def test_a_band_name_with_the_ring_spec_says_which_device_to_pass(tmp_path):
    from moq1.device.ble import BleError

    async def body():
        s = _session("ring-qc-01", "XX_AD96", tmp_path)
        with pytest.raises(BleError, match="add --device band-qc-01"):
            await s.connect(None, 1, name="band 1")

    asyncio.run(body())


def test_name_of_another_device_finds_nothing(tmp_path):
    from moq1.device.ble import BleError

    async def body():
        s = _session("ring-qc-01", "XX_B65A", tmp_path)
        with pytest.raises(BleError, match="no device named 'moq1 ring 2'"):
            await s.connect(None, 1, name="moq1 ring 2")

    asyncio.run(body())


# ----------------------------------------------------------------------------- the SDKs


def _copy_root(tmp_path: Path) -> Path:
    import shutil

    root = find_root()
    for part in ("platforms", "devices", "stand"):
        shutil.copytree(root / part, tmp_path / part)
    return tmp_path


@pytest.mark.parametrize("target", ["ts", "kotlin"])
def test_sdk_check_covers_the_name_map(target, tmp_path):
    from moq1.sdkgen import core

    root = find_root()
    out = root / "sdk" / target
    copy = _copy_root(tmp_path)
    assert core.check(copy, target, out).ok  # the committed SDK is current
    path = copy / "stand" / "names.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["devices"][1]["suffix"] = "1234"  # fill the band 2 slot
    path.write_text(json.dumps(data), encoding="utf-8")
    report = core.check(copy, target, out)
    assert not report.ok
    assert any("names" in f for f in report.stale), report


def test_sdk_generation_stops_on_a_bad_map(tmp_path):
    from moq1.sdkgen import core
    from moq1.sdkgen.errors import SdkError

    copy = _copy_root(tmp_path)
    (copy / "stand" / "names.json").write_text('{"devices": [{"suffix": "xyz"}]}', encoding="utf-8")
    with pytest.raises(SdkError, match="stand/names.json"):
        core.render(copy, "ts")


def test_the_android_sample_copy_agrees_with_the_file():
    import re

    text = find_root() / "apps/android-sample/app/src/main/kotlin/dev/moq1/sample/StandNames.kt"
    rows = re.findall(r'Row\("([0-9A-F]*)", "([^"]+)"\)', text.read_text(encoding="utf-8"))
    data = json.loads(FILE.read_text(encoding="utf-8"))
    assert rows == [(d["suffix"].upper(), d["name"]) for d in data["devices"]]


# ----------------------------------------------------------------------------- the CLI


class _Mixed(LoopbackBleClient):
    """A scan that sees a band, a ring and a speaker, as the stand does (fake: no radio)."""

    async def scan(self, timeout, service_uuid):
        from moq1.device import advert
        from moq1.spec import advertising

        seen = []
        for adv, device_id in (("XX_AD96", "band-qc-01"), ("XX_B65A", "ring-qc-01")):
            spec = load_device(device_id)
            seen.append(
                Found(
                    address=f"SIM-{device_id}",
                    name=adv,
                    rssi=-40,
                    service_uuids=[advertising.category_service(spec, spec["category"])],
                    manufacturer_data=advert.manufacturer_data(spec, device_id),
                )
            )
        seen.append(Found(address="SPK", name="Some Speaker", rssi=-70))
        return seen


def test_scan_lists_the_kind_of_the_chosen_device_unless_all(capsys, monkeypatch):
    from moq1.device import cli as device_cli

    monkeypatch.setattr(device_cli, "make_client", lambda args, spec: _Mixed(spec))

    def scan(*argv):
        code, out = cli(capsys, "device", "scan", "--sim", "--json", *argv)
        assert code == 0, out
        return json.loads(out)

    data = scan()  # the default device is the band
    assert data["category_filter"] == "band"
    assert [d["name"] for d in data["devices"]] == ["moq1 band 1"]
    data = scan("--device", "ring-qc-01")
    assert data["category_filter"] == "ring"
    assert [d["name"] for d in data["devices"]] == ["moq1 ring 1"]
    data = scan("--all")
    assert data["category_filter"] is None
    assert len(data["devices"]) == 3
    assert "XX_" not in json.dumps(data)


def test_scan_keeps_a_match_that_names_no_category(capsys, monkeypatch):
    """manufacturer data only: connect would take it for either kind, so scan lists it too."""
    from moq1.device import advert
    from moq1.device import cli as device_cli

    class MfrOnly(_Mixed):
        async def scan(self, timeout, service_uuid):
            spec = load_device("band-qc-01")
            mfr = advert.manufacturer_data(spec, "band-qc-01")
            return [Found(address="SIM-X", name="XX_0F1E", rssi=-50, manufacturer_data=mfr)]

    monkeypatch.setattr(device_cli, "make_client", lambda args, spec: MfrOnly(spec))
    for device in ("band-qc-01", "ring-qc-01"):
        code, out = cli(capsys, "device", "scan", "--sim", "--json", "--device", device)
        assert code == 0, out
        assert [d["name"] for d in json.loads(out)["devices"]] == ["moq1 device · 0F1E"]


def test_scan_with_no_device_of_the_kind_says_so(capsys, monkeypatch):
    from moq1.device import cli as device_cli

    class OnlyRing(_Mixed):
        async def scan(self, timeout, service_uuid):
            return (await super().scan(timeout, service_uuid))[1:]

    monkeypatch.setattr(device_cli, "make_client", lambda args, spec: OnlyRing(spec))
    code, out = cli(capsys, "device", "scan", "--sim", "--json")
    assert code != 0 and "no band devices found" in out and "--all" in out


def test_cli_name_accepts_the_sticker_form(capsys, tmp_path):
    code, out = cli(
        capsys, "device", "connect", "--device", "ring-qc-01", "--sim", "--json",
        "--name", "ring 1", "--capture-dir", str(tmp_path),
    )  # fmt: skip
    assert code == 0, out
    assert json.loads(out)["name"] == "moq1 ring"  # the sim's own name is not a listed one


def test_cli_scan_and_connect_show_the_friendly_name_in_text_and_json(capsys, tmp_path):
    for flag in ([], ["--json"]):
        code, out = cli(
            capsys, "device", "scan", "--device", "ring-qc-01", "--sim", *flag, "--name", "XX_35D2"
        )
        assert code == 0 and "moq1 ring 2" in out and "XX_35D2" not in out
    code, out = cli(
        capsys, "device", "connect", "--device", "ring-qc-01", "--sim", "--json",
        "--name", "XX_35D2", "--capture-dir", str(tmp_path),
    )  # fmt: skip
    assert code == 0
    assert json.loads(out)["name"] == "moq1 ring 2" and "XX_35D2" not in out
    code, out = cli(
        capsys, "device", "connect", "--device", "ring-qc-01", "--sim",
        "--name", "XX_35D2", "--capture-dir", str(tmp_path),
    )  # fmt: skip
    assert code == 0 and "connected to moq1 ring 2" in out and "XX_35D2" not in out
