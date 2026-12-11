"""The real Bluetooth LE client: ``bleak`` over the Mac's own radio.

``bleak`` is imported lazily, inside the methods, so importing this module (and running anything
with ``--sim``) never touches Bluetooth. Every bleak failure, and the usual macOS problems
(Bluetooth off, terminal not allowed to use Bluetooth), becomes a ``BleError`` whose message
points at docs/real-device.md.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import sys
from collections.abc import Awaitable, Callable
from typing import Any

from moq1.device.ble import BleClient, BleError, Found, NotifyCallback

log = logging.getLogger("moq1.device")

HINT = "See docs/real-device.md (Bluetooth on, terminal allowed, band free of phone apps)."
REFIND_SECONDS = 10.0  # the most the re-find before a connect waits for a new sighting
_PERMISSION_WORDS = ("not authorized", "unauthorized", "permission", "denied", "not allowed")
_POWER_WORDS = ("powered off", "turned off", "bluetooth is off", "not powered", "no adapter")


def _ble_error(action: str, exc: BaseException) -> BleError:
    text = str(exc) or type(exc).__name__
    low = text.lower()
    if isinstance(exc, TimeoutError):
        why = "timed out"
    elif any(w in low for w in _PERMISSION_WORDS):
        why = (
            f"{text}. This terminal app may not be allowed to use Bluetooth "
            "(System Settings > Privacy & Security > Bluetooth)"
        )
    elif any(w in low for w in _POWER_WORDS):
        why = f"{text}. Bluetooth looks switched off"
    else:
        why = text
    return BleError(f"{action} failed: {why}. {HINT}")


def _bleak() -> Any:
    try:
        import bleak
    except ImportError as e:  # pragma: no cover - bleak is a declared dependency
        raise BleError(f"the bleak package is not installed ({e}). {HINT}") from e
    return bleak


RetrieveConnected = Callable[[str], Awaitable[list[Found]]]  # service uuid -> held peripherals


async def retrieve_connected_darwin(service_uuid: str) -> list[Found]:
    """Peripherals this mac already holds connected that have ``service_uuid``.

    After a session, macOS can reconnect the band as an input device and the band then stops
    advertising, so a scan never sees it; CoreBluetooth still lists it for its service. Each result
    is a ``Found`` (marked ``fresh``) whose handle is the ``BLEDevice`` bleak connects through. A
    held peripheral has no advertisement: no rssi, no manufacturer data, only the service we asked
    for. Anything but macOS, or any failure to reach CoreBluetooth, gives an empty list."""
    if sys.platform != "darwin":
        return []
    try:
        from bleak.backends.corebluetooth.CentralManagerDelegate import CentralManagerDelegate
        from bleak.backends.device import BLEDevice
        from CoreBluetooth import CBUUID

        manager = CentralManagerDelegate.alloc().init()
        peripherals = manager.central_manager.retrieveConnectedPeripheralsWithServices_(
            [CBUUID.UUIDWithString_(service_uuid)]
        )
        out = []
        for p in peripherals or []:
            identifier = str(p.identifier().UUIDString())
            name = p.name()
            device = BLEDevice(identifier, name, (p, manager), 0)
            out.append(
                Found(
                    address=identifier,
                    name=str(name) if name else None,
                    rssi=None,
                    service_uuids=[service_uuid.lower()],
                    matches=True,
                    handle=device,
                    fresh=True,
                    held=True,
                )
            )
        return out
    except Exception:
        log.debug("could not list the peripherals this mac already holds", exc_info=True)
        return []


def _say_held(text: str) -> None:
    print(text, file=sys.stderr)


class BleakBleClient(BleClient):
    simulated = False

    def __init__(
        self,
        retrieve_connected: RetrieveConnected | None = None,
        notice: Callable[[str], None] | None = None,
    ) -> None:
        """``retrieve_connected`` (a seam for tests) lists the peripherals the mac already holds;
        ``notice`` receives the one line said when a device found that way is chosen for connect
        (default: stderr; the cli in json mode silences it)."""
        self._client: Any = None
        self._closing = False
        self._retrieve = retrieve_connected or retrieve_connected_darwin
        self._notice = notice if notice is not None else _say_held

    async def find_held(self, service_uuid: str | None) -> list[Found]:
        """The fallback for a scan that did not see the device: peripherals already connected to
        this mac with the platform's service (darwin only; empty elsewhere or on any failure)."""
        if not service_uuid:
            return []
        try:
            held = list(await self._retrieve(service_uuid.lower()))
        except Exception:
            log.debug("held-peripheral lookup failed", exc_info=True)
            return []
        return held

    async def scan(self, timeout: float, service_uuid: str | None) -> list[Found]:
        bleak = _bleak()
        try:
            seen = await bleak.BleakScanner.discover(timeout=timeout, return_adv=True)
        except Exception as e:
            raise _ble_error("scan", e) from e
        want = service_uuid.lower() if service_uuid else None
        out = [
            self._make_found(device, adv, want, str(address))
            for address, (device, adv) in seen.items()
        ]
        out.sort(key=lambda f: f.rssi if f.rssi is not None else -999, reverse=True)
        return out

    @staticmethod
    def _make_found(device: Any, adv: Any, want: str | None, address: str | None = None) -> Found:
        uuids = [str(u).lower() for u in (getattr(adv, "service_uuids", None) or [])]
        return Found(
            address=address if address is not None else str(getattr(device, "address", "")),
            name=getattr(adv, "local_name", None) or getattr(device, "name", None),
            rssi=getattr(adv, "rssi", None),
            service_uuids=uuids,
            matches=want is not None and want in uuids,
            manufacturer_data={
                int(k): bytes(v) for k, v in (getattr(adv, "manufacturer_data", None) or {}).items()
            },
            handle=device,
        )

    async def find(
        self, predicate: Callable[[Found], bool], timeout: float, service_uuid: str | None = None
    ) -> Found | None:
        """One scanner call that stops at the first advertisement the predicate accepts; the
        result is marked ``fresh`` so ``connect`` goes straight through its device."""
        bleak = _bleak()
        want = service_uuid.lower() if service_uuid else None
        hit: list[Found] = []

        def accept(device: Any, adv: Any) -> bool:
            f = self._make_found(device, adv, want)
            if predicate(f):
                f.fresh = True
                hit.append(f)
                return True
            return False

        try:
            device = await bleak.BleakScanner.find_device_by_filter(accept, timeout=timeout)
        except Exception as e:
            raise _ble_error("scan", e) from e
        return hit[-1] if device is not None and hit else None

    async def connect(self, found: Found, timeout: float) -> None:
        bleak = _bleak()
        self._closing = False
        if found.held:  # said only now that this device is the one chosen
            self._notice(
                "connecting through a device already connected to this mac (held by the system, "
                "so it is not advertising). Its category (band or ring) is unknown: use "
                "--address or --name to be sure it is the one you mean."
            )
        # Connect through a fresh sighting of the device: on the first hardware day the macOS
        # identifiers from an earlier scan did not connect. So find that exact device again
        # (stops at the first sighting; harmless and quick) and connect through what it returns;
        # if it is not seen again, fall back to the scan's handle, then the bare address. A Found
        # from `find` is already a fresh sighting: no second scan.
        fresh = None
        if not found.fresh:
            try:
                fresh = await bleak.BleakScanner.find_device_by_filter(
                    lambda d, _adv: str(d.address) == found.address,
                    timeout=min(timeout, REFIND_SECONDS),
                )
            except Exception:  # the connect below reports the same problem, clearly
                fresh = None
        if fresh is not None:
            target = fresh
        else:
            target = found.handle if found.handle is not None else found.address
        client = bleak.BleakClient(target, disconnected_callback=self._on_bleak_disconnect)
        self._client = client
        try:
            await asyncio.wait_for(client.connect(timeout=timeout), timeout + 5.0)
        except Exception as e:
            self._closing = True
            self._client = None
            with contextlib.suppress(Exception):
                await client.disconnect()  # do not leave a half-open connection behind
            # the message names the address only; the name goes into `detail` (text mode),
            # quoted, escaped and shortened: the friendly name for a device of the family (its
            # advertised name is never shown), the advertised name for anything else
            err = _ble_error(f"connect to {found.address}", e)
            err.detail = f"device: {found.label[:40]!r}" if found.label else None
            if isinstance(e, TimeoutError):
                # seen on hardware day: a real ring took about 30 s to connect from a mac
                raise BleError(
                    f"{err} A connect can take up to about half a minute: keep the device close "
                    "and wait (--connect-timeout sets how long).",
                    detail=err.detail,
                ) from e
            raise err from e

    def _on_bleak_disconnect(self, _client: Any) -> None:
        if not self._closing:
            self._disconnected("link lost")

    async def disconnect(self) -> None:
        client, self._client = self._client, None
        if client is None:
            return
        self._closing = True
        try:
            await client.disconnect()
        except Exception as e:
            raise _ble_error("disconnect", e) from e

    @property
    def is_connected(self) -> bool:
        return self._client is not None and bool(self._client.is_connected)

    def _need(self) -> Any:
        if self._client is None:
            raise BleError("not connected")
        return self._client

    async def start_notify(self, char_uuid: str, callback: NotifyCallback) -> None:
        client = self._need()
        uuid = char_uuid.lower()

        def on_data(_sender: Any, data: bytearray) -> None:
            callback(uuid, bytes(data))

        try:
            await client.start_notify(uuid, on_data)
        except Exception as e:
            raise _ble_error(f"subscribe to {uuid}", e) from e

    async def write(self, char_uuid: str, data: bytes, response: bool = False) -> None:
        client = self._need()
        try:
            await client.write_gatt_char(char_uuid.lower(), data, response=response)
        except Exception as e:
            raise _ble_error(f"write to {char_uuid}", e) from e

    async def read(self, char_uuid: str) -> bytes:
        client = self._need()
        try:
            return bytes(await client.read_gatt_char(char_uuid.lower()))
        except Exception as e:
            raise _ble_error(f"read of {char_uuid}", e) from e
