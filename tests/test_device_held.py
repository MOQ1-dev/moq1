"""A band the mac already holds (reconnected as an input device, no longer advertising) is found
through the bleak client's fallback. Fakes only: no Bluetooth, no pyobjc."""

from __future__ import annotations

import asyncio
import sys
import types

import pytest
from test_device_bridge import FakeBleak, _band_adv, _ring_adv

from moq1.device.ble import BleError, Found
from moq1.device.bleak_client import BleakBleClient, retrieve_connected_darwin
from moq1.device.session import DeviceSession
from moq1.spec import load_device

SERVICE = "6e40fff0-b5a3-f393-e0a9-e50e24dcca9e"


@pytest.fixture
def fake_bleak(monkeypatch):
    fake = FakeBleak()
    monkeypatch.setitem(sys.modules, "bleak", fake)
    return fake


def run(coro):
    return asyncio.run(asyncio.wait_for(coro, 30))


class Held:
    """A fake lookup of held peripherals; records the service uuids it was asked for."""

    def __init__(self, *peripherals: tuple[str, str | None], fail: bool = False):
        self.peripherals = peripherals
        self.fail = fail
        self.asked: list[str] = []
        self.handles: dict[str, object] = {}

    async def __call__(self, service_uuid: str) -> list[Found]:
        self.asked.append(service_uuid)
        if self.fail:
            raise RuntimeError("corebluetooth is not here")
        out = []
        for address, name in self.peripherals:
            handle = self.handles.setdefault(address, object())
            out.append(
                Found(
                    address=address,
                    name=name,
                    rssi=None,
                    service_uuids=[service_uuid],
                    matches=True,
                    handle=handle,
                    fresh=True,
                    held=True,
                )
            )
        return out


def _session(held, tmp_path, said=None):
    client = BleakBleClient(held, notice=(said.append if said is not None else lambda _l: None))
    return client, DeviceSession(client, load_device("band-qc-01"), tmp_path)


def test_scan_finds_nothing_so_the_connect_goes_through_the_held_peripheral(fake_bleak, tmp_path):
    held, said = Held(("HELD-1", "some band")), []
    client, session = _session(held, tmp_path, said)

    async def body():
        target = await session.connect(timeout=1)
        assert target.address == "HELD-1" and target.category is None and target.matches
        assert fake_bleak.clients[0].address is held.handles["HELD-1"]
        assert fake_bleak.refinds == []  # a held peripheral is not re-found by a scan
        await session.disconnect()

    run(body())
    assert held.asked == [SERVICE]  # the uuid came from the spec
    assert len(said) == 1 and "already connected" in said[0] and "unknown" in said[0]
    assert "some band" not in said[0]  # device-supplied names stay out of the line


def test_the_fallback_is_not_used_when_the_scan_finds_the_device(fake_bleak, tmp_path):
    fake_bleak.adverts = {"BAND": _band_adv("band_0001")}
    held, said = Held(("HELD-1", None)), []
    _client, session = _session(held, tmp_path, said)

    async def body():
        target = await session.connect(timeout=1)
        assert target.address == "BAND"
        await session.disconnect()

    run(body())
    assert held.asked == [] and said == []


def test_the_fallback_is_not_used_for_an_address_the_scan_finds(fake_bleak, tmp_path):
    fake_bleak.adverts = {"BAND": _band_adv("band_0001")}
    held = Held(("HELD-1", None))
    _client, session = _session(held, tmp_path)
    found = run(session.find(1, address="BAND"))
    assert found.address == "BAND" and held.asked == []


def test_address_selects_by_identifier(fake_bleak, tmp_path):
    held = Held(("HELD-1", "one"), ("HELD-2", "two"))
    _client, session = _session(held, tmp_path)
    assert run(session.find(1, address="held-2")).address == "HELD-2"
    with pytest.raises(BleError, match="HELD-3|was not seen"):
        run(session.find(1, address="HELD-3"))


def test_name_selects_by_name(fake_bleak, tmp_path):
    held = Held(("HELD-1", "one"), ("HELD-2", "two"))
    _client, session = _session(held, tmp_path)
    assert run(session.find(1, name="Two")).address == "HELD-2"
    with pytest.raises(BleError, match="no device named"):
        run(session.find(1, name="three"))


def test_two_held_peripherals_without_a_selector_are_ambiguous(fake_bleak, tmp_path):
    held = Held(("HELD-1", "one"), ("HELD-2", "two"))
    _client, session = _session(held, tmp_path)
    with pytest.raises(BleError, match="2 devices could be"):
        run(session.connect(timeout=1))


@pytest.mark.parametrize("held", [Held(), Held(fail=True)])
def test_an_empty_or_failing_lookup_keeps_the_not_found_error(fake_bleak, tmp_path, held):
    _client, session = _session(held, tmp_path)
    with pytest.raises(BleError, match="no device that looks like a band"):
        run(session.connect(timeout=1))
    with pytest.raises(BleError, match="no device named"):
        run(session.find(1, name="x"))


def test_scan_lists_a_held_peripheral(fake_bleak, tmp_path):
    held = Held(("HELD-1", None))
    _client, session = _session(held, tmp_path)
    listed = run(session.scan(1))
    assert [f.address for f in listed] == ["HELD-1"]
    assert listed[0].matched_by == ["service"] and listed[0].category is None


def test_no_service_uuid_means_no_lookup(fake_bleak):
    held = Held(("HELD-1", None))
    client = BleakBleClient(held)
    assert run(client.find_held(None)) == []
    assert held.asked == []


def test_a_ring_nearby_does_not_hide_the_held_band(fake_bleak, tmp_path):
    fake_bleak.adverts = {"RING": _ring_adv("ring_0001")}
    held = Held(("HELD-1", None))
    _client, session = _session(held, tmp_path)

    async def body():
        target = await session.connect(timeout=1)
        assert target.address == "HELD-1"  # not the ring: it is no candidate for a band
        await session.disconnect()

    run(body())
    assert held.asked == [SERVICE]


def test_the_notice_is_said_only_when_the_held_device_is_chosen(fake_bleak, tmp_path):
    held, said = Held(("HELD-1", "one"), ("HELD-2", "two")), []
    _client, session = _session(held, tmp_path, said)
    with pytest.raises(BleError, match="2 devices could be"):
        run(session.connect(timeout=1))
    with pytest.raises(BleError, match="no device named"):
        run(session.find(1, name="three"))
    assert said == []  # ambiguity and a miss: nothing said

    async def body():
        await session.connect(address="HELD-2", timeout=1)
        await session.disconnect()

    run(body())
    assert len(said) == 1
    assert "unknown" in said[0] and "--address" in said[0] and "--name" in said[0]
    assert "two" not in said[0]


def test_retrieve_connected_darwin_with_fake_modules(monkeypatch):
    class Peripheral:
        def identifier(self):
            return types.SimpleNamespace(UUIDString=lambda: "PERIPHERAL-1")

        def name(self):
            return "some band"

    asked = []
    peripheral = Peripheral()

    class FakeCentral:
        def retrieveConnectedPeripheralsWithServices_(self, uuids):
            asked.append(uuids)
            return [peripheral]

    class FakeDelegate:
        central_manager = FakeCentral()

        @classmethod
        def alloc(cls):
            return types.SimpleNamespace(init=lambda: FakeDelegate)

    class FakeDevice:
        def __init__(self, address, name, details, rssi):
            self.address, self.name, self.details, self.rssi = address, name, details, rssi

    def module(name, **attrs):
        mod = types.ModuleType(name)
        mod.__dict__.update(attrs)
        monkeypatch.setitem(sys.modules, name, mod)

    module(
        "CoreBluetooth",
        CBUUID=types.SimpleNamespace(UUIDWithString_=lambda text: ("cbuuid", text)),
    )
    module(
        "bleak.backends.corebluetooth.CentralManagerDelegate", CentralManagerDelegate=FakeDelegate
    )
    module("bleak.backends.device", BLEDevice=FakeDevice)
    monkeypatch.setattr(sys, "platform", "darwin")

    found = run(retrieve_connected_darwin(SERVICE))
    assert asked == [[("cbuuid", SERVICE)]]
    assert len(found) == 1
    f = found[0]
    assert f.address == "PERIPHERAL-1" and f.name == "some band" and f.held and f.fresh
    assert f.service_uuids == [SERVICE] and f.rssi is None
    assert f.handle.details == (peripheral, FakeDelegate)  # (peripheral, manager)

    # an exception inside gives an empty list, never an error
    def boom(_uuids):
        raise RuntimeError("corebluetooth said no")

    monkeypatch.setattr(FakeCentral, "retrieveConnectedPeripheralsWithServices_", boom)
    assert run(retrieve_connected_darwin(SERVICE)) == []


def test_the_default_lookup_is_empty_off_macos(monkeypatch):
    # the conftest guard replaced the module attribute; the real function is imported above
    monkeypatch.setattr(sys, "platform", "linux")
    assert run(retrieve_connected_darwin(SERVICE)) == []
