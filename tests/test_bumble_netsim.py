"""The twin as a BLE peripheral through bumble, tested in-process: a bumble central talks to our
transport over a LocalLink (no emulator, no radio). Everything here is simulated."""

from __future__ import annotations

import asyncio
import sys

import pytest

from moq1.cli import main
from moq1.core import Codec
from moq1.spec import load_device
from moq1.transports import bumble_netsim
from moq1.transports.bumble_netsim import (
    BumbleMissingError,
    BumbleNetsimTransport,
    fit_name,
    stable_address,
)
from moq1.transports.runner import build

TIMEOUT = 8


def _uuids(spec):
    return [
        (svc["uuid"].lower(), [c["uuid"].lower() for c in svc["characteristics"]])
        for svc in spec["gatt"]["services"]
    ]


class Rig:
    """Our transport (peripheral) and a bumble central on one LocalLink."""

    def __init__(self, device_id="band-qc-01"):
        self.spec = load_device(device_id)
        self.codec = Codec(self.spec)
        self.host = build(self.spec)
        self.transport = None
        self.central = None
        self.conn = None
        self.peer = None
        self.notes: dict[str, asyncio.Queue] = {}
        self.disconnected = asyncio.Event()

    async def up(self, **kwargs):
        from bumble.controller import Controller
        from bumble.device import Device, Peer
        from bumble.hci import Address
        from bumble.link import LocalLink
        from bumble.transport.common import AsyncPipeSink

        link = LocalLink()
        c1 = Controller("periph", link=link)
        c2 = Controller("central", link=link)
        self.transport = BumbleNetsimTransport(hci=(c1, AsyncPipeSink(c1)), **kwargs)
        await self.transport.start(self.host)
        self.central = Device.with_hci(
            "central", Address("F1:F1:F1:F1:F1:F1"), c2, AsyncPipeSink(c2)
        )
        await self.central.power_on()
        self.conn = await self.central.connect(Address(self.transport.address))
        self.conn.on("disconnection", lambda *_: self.disconnected.set())
        self.peer = Peer(self.conn)
        await self.peer.discover_services()
        for service in self.peer.services:
            await self.peer.discover_characteristics(service=service)
        return self

    def char(self, uuid):
        from bumble.core import UUID

        found = self.peer.get_characteristics_by_uuid(UUID(uuid))
        assert found, f"characteristic {uuid} not found"
        return found[0]

    async def subscribe(self, uuid):
        q: asyncio.Queue = asyncio.Queue()
        self.notes[uuid] = q
        await self.peer.subscribe(self.char(uuid), q.put_nowait)
        return q

    async def down(self):
        if self.transport is not None:
            await self.transport.stop()


def run(body, device_id="band-qc-01", **kwargs):
    pytest.importorskip("bumble")

    async def main_():
        rig = Rig(device_id)
        async with rig.host.running():
            try:
                await rig.up(**kwargs)
                await body(rig)
            finally:
                await rig.down()

    async def guarded():
        await asyncio.wait_for(main_(), TIMEOUT * 2)

    asyncio.run(guarded())


def uart(rig, ref):
    return rig.codec.char_uuid(ref)


def test_every_spec_service_and_characteristic_is_exposed():
    async def body(rig):
        from bumble.core import UUID

        found = {s.uuid.to_bytes(force_128=True) for s in rig.peer.services}
        for svc_uuid, chars in _uuids(rig.spec):
            assert UUID(svc_uuid).to_bytes(force_128=True) in found
            for c in chars:
                assert rig.char(c) is not None

    run(body)


def test_battery_request_gets_the_twins_battery_level():
    async def body(rig):
        rig.host.twin.state.battery = 61
        notes = await rig.subscribe(uart(rig, "uart.notify"))
        req = rig.codec.encode_request("battery")
        await rig.peer.write_value(rig.char(uart(rig, "uart.write")), req, with_response=True)
        # the twin may send unsolicited reports (device_report) on the same characteristic
        # before the answer, as a real band can: skip them
        while True:
            got = rig.codec.decode(bytes(await asyncio.wait_for(notes.get(), TIMEOUT)), "response")
            if got.command == "battery":
                break
        assert got.values["level"] == 61

    run(body)


def test_realtime_heart_rate_streams_the_twins_value():
    async def body(rig):
        rig.host.twin.state.heart_rate = 77
        notes = await rig.subscribe(uart(rig, "uart.notify"))
        req = rig.codec.encode_request(
            "realtime_start", {"data_type": "heart_rate", "action": "start"}
        )
        await rig.peer.write_value(rig.char(uart(rig, "uart.write")), req, with_response=False)
        seen = []
        while not seen:
            got = rig.codec.decode(bytes(await asyncio.wait_for(notes.get(), TIMEOUT)), "response")
            if got.command == "realtime_start" and got.values.get("value"):
                seen.append(got.values["value"])
        assert seen == [77]

    run(body)


def test_read_firmware_revision_returns_the_twins_text():
    async def body(rig):
        value = await rig.peer.read_value(
            rig.char(uart(rig, "device_information.firmware_revision"))
        )
        assert bytes(value) == rig.host.twin.read(uart(rig, "device_information.firmware_revision"))
        assert bytes(value).decode()  # not empty

    run(body)


def test_read_while_link_is_down_is_an_att_error_not_a_crash():
    from bumble.att import ATT_Error

    async def body(rig):
        rig.host.twin.link_up = False
        with pytest.raises(ATT_Error):
            await rig.peer.read_value(rig.char(uart(rig, "device_information.firmware_revision")))
        rig.host.twin.link_up = True

    run(body)


def test_disconnect_fault_drops_the_central():
    async def body(rig):
        rig.host.fault("disconnect", True)
        await asyncio.wait_for(rig.disconnected.wait(), TIMEOUT)

    run(body)


def test_stop_is_idempotent_and_removes_listeners():
    async def body(rig):
        await rig.transport.stop()
        await rig.transport.stop()
        assert rig.host._notify_listeners == []
        assert rig.host._link_listeners == []

    run(body)


def test_start_twice_is_refused():
    async def body(rig):
        with pytest.raises(RuntimeError, match="already started"):
            await rig.transport.start(rig.host)

    run(body)


def test_ring_runs_too():
    async def body(rig):
        assert rig.transport.service_uuid == rig.transport._primary_service_uuid(rig.host)
        for _svc, chars in _uuids(rig.spec):
            for c in chars:
                rig.char(c)

    run(body, "ring-qc-01")


# --- no emulator needed below


def test_addresses_are_stable_distinct_static_random():
    band, ring = stable_address("band-qc-01"), stable_address("ring-qc-01")
    assert band != ring
    assert band == stable_address("band-qc-01")
    for addr in (band, ring):
        octets = addr.split(":")
        assert len(octets) == 6
        assert int(octets[0], 16) >> 6 == 0b11  # random static


def test_advertised_name_fits_the_scan_response():
    assert fit_name("band-qc-01 (simulated)") == "band-qc-01 (simulated)"
    long = fit_name("x" * 100)
    assert 2 + len(long.encode()) <= 31
    wide = fit_name("é" * 100)
    assert 2 + len(wide.encode()) <= 31 and set(wide) == {"é"}


def test_default_name_is_device_id_simulated():
    pytest.importorskip("bumble")

    async def main_():
        from bumble.controller import Controller
        from bumble.link import LocalLink
        from bumble.transport.common import AsyncPipeSink

        host = build(load_device("ring-qc-01"))
        c = Controller("p", link=LocalLink())
        t = BumbleNetsimTransport(hci=(c, AsyncPipeSink(c)))
        await t.start(host)
        try:
            assert t.advertised_name == "ring-qc-01 (simulated)"
            assert t.service_uuid == "6e40fff0-b5a3-f393-e0a9-e50e24dcca9e"
        finally:
            await t.stop()

    asyncio.run(asyncio.wait_for(main_(), TIMEOUT))


def test_missing_bumble_gives_an_install_hint(monkeypatch):
    monkeypatch.setitem(sys.modules, "bumble", None)
    with pytest.raises(BumbleMissingError) as e:
        asyncio.run(BumbleNetsimTransport().start(build(load_device("band-qc-01"))))
    assert "--extra android" in str(e.value)
    assert isinstance(e.value, RuntimeError)


def test_unreachable_netsim_is_a_clear_error(monkeypatch):
    pytest.importorskip("bumble")
    import bumble.transport as bt

    async def refuse(spec):
        raise ConnectionError("connection refused")

    monkeypatch.setattr(bt, "open_transport", refuse)
    with pytest.raises(bumble_netsim.NetsimUnavailableError) as e:
        asyncio.run(BumbleNetsimTransport().start(build(load_device("band-qc-01"))))
    assert "no netsim found" in str(e.value) and "connection refused" in str(e.value)


def test_controller_failure_after_netsim_opened_is_a_clear_error(monkeypatch):
    """netsim answers but the controller never comes up: closed transport, clean error."""
    pytest.importorskip("bumble")
    import bumble.transport as bt
    from bumble.device import Device

    closed = []

    class Opened:
        source = sink = object()

        async def close(self):
            closed.append(True)

    async def opened(spec):
        return Opened()

    def broken(*args, **kwargs):
        raise OSError("controller gone")

    monkeypatch.setattr(bt, "open_transport", opened)
    monkeypatch.setattr(Device, "with_hci", staticmethod(broken))
    with pytest.raises(bumble_netsim.NetsimUnavailableError, match="controller gone"):
        asyncio.run(BumbleNetsimTransport().start(build(load_device("band-qc-01"))))
    assert closed == [True]


def test_cli_android_without_bumble_exits_2_with_install_hint(monkeypatch, capsys):
    monkeypatch.setitem(sys.modules, "bumble", None)
    code = main(["twin", "band-qc-01", "--android", "--port", "0", "--json"])
    assert code == 2
    out = capsys.readouterr()
    assert "--extra android" in out.err + out.out
