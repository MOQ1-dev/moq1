"""Bumble / netsim transport: the twin as a BLE peripheral inside the android emulator.

A bumble device is attached to the emulator's netsim virtual controller. Its GATT server is built
from the merged spec (one service per spec service, one characteristic per spec characteristic),
writes go to ``host.write``, reads to ``host.read`` and the host's notifications are pushed to
subscribed centrals. When the twin's simulated link drops, connected centrals are disconnected;
advertising keeps restarting so an app can reconnect.

Bumble is an optional extra (``bumble[android]``). Nothing from it is imported at module level, so
this module imports without it; ``start`` raises ``BumbleMissingError`` with the install command.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import logging
from collections.abc import Callable
from typing import Any

from moq1.core.engine import Outgoing
from moq1.transports.base import HostError, Transport, TwinHost

log = logging.getLogger("moq1.bumble")

INSTALL_HINT = (
    'install the android extra: `uv run --extra android moq1 ...` or `uvx --from ".[android]" '
    "moq1 ..."
    "`"
)
DEFAULT_SPEC = "android-netsim"
MAX_NAME_BYTES = 29  # a scan response is 31 bytes; the local name record needs 2 of them
_CLOSE_TIMEOUT = 3.0


class BumbleMissingError(RuntimeError):
    """The optional bumble package is not installed."""


class NetsimUnavailableError(RuntimeError):
    """The bumble transport (netsim) could not be opened."""


def check_available() -> None:
    """Raise ``BumbleMissingError`` unless bumble (with the netsim dependencies) can be imported."""
    try:
        import bumble  # noqa: F401
        import bumble.device  # noqa: F401
    except ImportError as e:
        raise BumbleMissingError(f"bumble is not installed ({e}); {INSTALL_HINT}") from e


def stable_address(device_id: str) -> str:
    """A random static address (top two bits of the first byte set) derived from the device id,
    so every device keeps its own address across runs."""
    raw = bytearray(hashlib.sha256(f"moq1:{device_id}".encode()).digest()[:6])
    raw[0] |= 0xC0
    return ":".join(f"{b:02X}" for b in raw)


def fit_name(name: str) -> str:
    """Truncate a local name so its advertising record fits a 31-byte scan response."""
    data = name.encode("utf-8")[:MAX_NAME_BYTES]
    return data.decode("utf-8", errors="ignore")


def _with_name_option(spec: str, name: str) -> str:
    """Add ``name=<name>`` to an android-netsim spec unless it already names the chip."""
    prefix, sep, rest = spec.partition(":")
    if prefix != "android-netsim" or "name=" in rest:
        return spec
    if not sep:
        return f"{spec}:name={name}"
    return f"{spec},name={name}" if rest else f"{spec}name={name}"


class BumbleNetsimTransport(Transport):
    name = "bumble-netsim"

    def __init__(
        self,
        transport_spec: str = DEFAULT_SPEC,
        name: str | None = None,
        hci: tuple[Any, Any] | None = None,
    ):
        self.transport_spec = transport_spec
        self._name = name
        self._hci = hci
        self.advertised_name: str = fit_name(name) if name else ""
        self.address: str = ""
        self.service_uuid: str = ""
        self.host: TwinHost | None = None
        self.device: Any = None
        self._transport: Any = None
        self._chars: dict[str, Any] = {}
        self._queue: asyncio.Queue[Outgoing] | None = None
        self._worker: asyncio.Task | None = None
        self._tasks: set[asyncio.Task] = set()
        self._notify_fn: Callable[[Outgoing], None] | None = None
        self._link_fn: Callable[[bool, str], None] | None = None
        self._started = False

    # --- lifecycle

    async def start(self, host: TwinHost) -> None:
        if self._started:
            raise RuntimeError("this transport is already started; stop it first")
        check_available()
        from bumble.core import AdvertisingData
        from bumble.device import Device
        from bumble.hci import Address

        self.host = host
        device_id = host.device_id
        self.advertised_name = fit_name(self._name or f"{device_id} (simulated)")
        self.address = stable_address(device_id)
        self.service_uuid = self._primary_service_uuid(host)

        owned = None
        if self._hci is None:
            owned = await self._open_transport(_with_name_option(self.transport_spec, device_id))
            source, sink = owned.source, owned.sink
        else:
            source, sink = self._hci
        try:
            device = Device.with_hci(self.advertised_name, Address(self.address), source, sink)
            device.add_services(self._build_services(host))
            await device.power_on()
            from bumble.core import UUID

            adv = AdvertisingData(
                [
                    (AdvertisingData.FLAGS, bytes([0x06])),
                    (
                        AdvertisingData.COMPLETE_LIST_OF_128_BIT_SERVICE_CLASS_UUIDS,
                        bytes(UUID(self.service_uuid)),
                    ),
                ]
            )
            scan = AdvertisingData(
                [(AdvertisingData.COMPLETE_LOCAL_NAME, self.advertised_name.encode("utf-8"))]
            )
            await device.start_advertising(
                auto_restart=True,
                advertising_data=bytes(adv),
                scan_response_data=bytes(scan),
            )
        except BaseException as e:
            if owned is not None:
                with contextlib.suppress(Exception):
                    await owned.close()
            if owned is not None and isinstance(e, Exception):
                # netsim answered but the virtual controller did not come up (the emulator
                # stopped mid-start, for example): the same clean error as no netsim at all
                raise NetsimUnavailableError(
                    "netsim did not bring up the virtual controller "
                    f"(see docs/android-emulator.md): {e}"
                ) from e
            raise
        self._transport = owned
        self.device = device
        loop = asyncio.get_running_loop()
        self._queue = asyncio.Queue()
        self._worker = loop.create_task(self._pump_notifications())
        self._notify_fn = self._on_notify
        self._link_fn = self._on_link
        host.add_notify_listener(self._notify_fn)
        host.add_link_listener(self._link_fn)
        self._started = True
        log.info(
            "advertising %r as %s on %s (simulated)", self.advertised_name, self.address, self.name
        )

    async def stop(self) -> None:
        if not self._started and self.device is None and self._transport is None:
            return
        self._started = False
        host = self.host
        if host is not None:
            if self._notify_fn is not None:
                host.remove_notify_listener(self._notify_fn)
            if self._link_fn is not None:
                host.remove_link_listener(self._link_fn)
        self._notify_fn = self._link_fn = None
        for task in [self._worker, *self._tasks]:
            if task is not None:
                task.cancel()
        for task in [self._worker, *self._tasks]:
            if task is not None:
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await task
        self._worker = None
        self._tasks.clear()
        device, self.device = self.device, None
        if device is not None:
            await self._quietly(device.stop_advertising())
            for conn in list(device.connections.values()):
                await self._quietly(device.disconnect(conn, _remote_terminated()))
            await self._quietly(device.power_off())
        transport, self._transport = self._transport, None
        if transport is not None:
            await self._quietly(transport.close())

    @staticmethod
    async def _quietly(coro: Any) -> None:
        try:
            await asyncio.wait_for(coro, _CLOSE_TIMEOUT)
        except Exception as e:  # shutdown must go on whatever one step does
            log.debug("bumble shutdown step failed: %r", e)

    async def _open_transport(self, spec: str) -> Any:
        try:
            from bumble.transport import open_transport

            return await open_transport(spec)
        except ImportError as e:
            raise BumbleMissingError(
                f"bumble transport needs more packages ({e}); {INSTALL_HINT}"
            ) from e
        except Exception as e:
            raise NetsimUnavailableError(
                "no netsim found: start the android emulator first "
                f"(see docs/android-emulator.md); opening {spec!r} failed: {e}"
            ) from e

    # --- gatt

    @staticmethod
    def _primary_service_uuid(host: TwinHost) -> str:
        codec = host.twin.codec
        ref = codec.framings[codec.default_framing].write_ref
        service = codec.chars[ref].service  # type: ignore[index]
        for svc in (host.twin.spec.get("gatt") or {}).get("services") or []:
            if svc["name"] == service:
                return str(svc["uuid"]).lower()
        raise RuntimeError(f"service {service!r} of the default framing is not in the gatt spec")

    def _build_services(self, host: TwinHost) -> list[Any]:
        from bumble.att import ATT_Error, ErrorCode
        from bumble.gatt import Characteristic, CharacteristicValue, Service

        props = Characteristic.Properties
        services = []
        for svc in (host.twin.spec.get("gatt") or {}).get("services") or []:
            chars = []
            for ch in svc.get("characteristics") or []:
                uuid = str(ch["uuid"]).lower()
                role = ch["role"]
                if role == "write":
                    value = CharacteristicValue(write=self._make_write(uuid, ATT_Error, ErrorCode))
                    char = Characteristic(
                        uuid,
                        props.WRITE | props.WRITE_WITHOUT_RESPONSE,
                        Characteristic.WRITEABLE,
                        value,
                    )
                elif role == "read":
                    value = CharacteristicValue(read=self._make_read(uuid, ATT_Error, ErrorCode))
                    char = Characteristic(uuid, props.READ, Characteristic.READABLE, value)
                elif role == "notify":
                    char = Characteristic(uuid, props.NOTIFY, Characteristic.READABLE, b"")
                else:
                    log.warning("characteristic %s has unknown role %r: not exposed", uuid, role)
                    continue
                self._chars[uuid] = char
                chars.append(char)
            services.append(Service(str(svc["uuid"]).lower(), chars))
        return services

    def _make_write(self, uuid: str, att_error: Any, error_code: Any) -> Callable[..., None]:
        def write(_connection: Any, value: bytes) -> None:
            assert self.host is not None
            try:
                self.host.write(uuid, bytes(value))
            except Exception as e:
                log.warning("write to %s refused: %s", uuid, e)
                raise att_error(error_code.UNLIKELY_ERROR) from e

        return write

    def _make_read(self, uuid: str, att_error: Any, error_code: Any) -> Callable[..., bytes]:
        def read(_connection: Any) -> bytes:
            assert self.host is not None
            try:
                return self.host.read(uuid)
            except HostError as e:
                log.info("read of %s refused: %s", uuid, e)
                raise att_error(error_code.UNLIKELY_ERROR) from e
            except Exception as e:
                log.warning("read of %s failed: %s", uuid, e)
                raise att_error(error_code.UNLIKELY_ERROR) from e

        return read

    # --- host to central

    def _on_notify(self, out: Outgoing) -> None:
        if self._queue is not None:
            self._queue.put_nowait(out)

    async def _pump_notifications(self) -> None:
        """Send notifications one at a time, in the order the host produced them."""
        assert self._queue is not None
        while True:
            out = await self._queue.get()
            char = self._chars.get(out.char_uuid.lower())
            device = self.device
            if char is None or device is None:
                continue
            try:
                await device.notify_subscribers(char, out.data)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                log.warning("notification on %s failed: %s", out.char_uuid, e)

    def _on_link(self, up: bool, reason: str) -> None:
        if up or self.device is None:
            return
        for conn in list(self.device.connections.values()):
            task = asyncio.get_running_loop().create_task(self._drop(conn, reason))
            self._tasks.add(task)
            task.add_done_callback(self._tasks.discard)

    async def _drop(self, conn: Any, reason: str) -> None:
        log.info("link dropped (%s): disconnecting the central", reason or "no reason")
        try:
            await self.device.disconnect(conn, _remote_terminated())
        except Exception as e:
            log.warning("disconnect failed: %s", e)


def _remote_terminated() -> int:
    from bumble.hci import HCI_REMOTE_USER_TERMINATED_CONNECTION_ERROR

    return int(HCI_REMOTE_USER_TERMINATED_CONNECTION_ERROR)
