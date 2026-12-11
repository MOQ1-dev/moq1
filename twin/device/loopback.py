"""The loopback client: the same ``BleClient`` interface, backed by an in-process twin.

Used by ``moq1 device ... --sim`` and by tests. The radio is never touched. ``.host`` is the
``TwinHost`` so tests and the MCP can inject faults (``client.host.fault("disconnect", True)``).
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from moq1.core.engine import Outgoing
from moq1.device import advert
from moq1.device.ble import BleClient, BleError, Found, NotifyCallback
from moq1.transports.base import HostError
from moq1.transports.runner import build


class LoopbackBleClient(BleClient):
    simulated = True

    def __init__(self, spec: dict[str, Any], seed: int = 1, name: str | None = None):
        """``name`` sets the advertised name (tests and evals use it to inject odd names)."""
        self.spec = spec
        self.host = build(spec, seed)
        self.device_id: str = spec.get("id", "unknown")
        self.address = f"SIM-{self.device_id}"
        self.name = name if name is not None else f"{self.device_id} (simulated)"
        self._connected = False
        self._listeners: list = []
        self._link_listener = None

    def _service_uuids(self) -> list[str]:
        """What it advertises, like a real unit: the category's 16-bit service. When the spec
        has no advertising section, the platform's own services (the old behaviour)."""
        if (self.spec.get("advertising") or {}).get("services"):
            service = advert.category_service(self.spec)
            return [service] if service else []
        services = (self.spec.get("gatt") or {}).get("services") or []
        return [str(s["uuid"]).lower() for s in services]

    async def scan(self, timeout: float, service_uuid: str | None) -> list[Found]:
        uuids = self._service_uuids()
        return [
            Found(
                address=self.address,
                name=self.name,
                rssi=-40,
                service_uuids=uuids,
                matches=service_uuid is not None and service_uuid.lower() in uuids,
                manufacturer_data=advert.manufacturer_data(self.spec, self.device_id),
                handle=self.address,
            )
        ]

    async def find(
        self, predicate: Callable[[Found], bool], timeout: float, service_uuid: str | None = None
    ) -> Found | None:
        for f in await self.scan(timeout, service_uuid):
            if predicate(f):
                f.fresh = True
                return f
        return None

    async def connect(self, found: Found, timeout: float) -> None:
        if found.address != self.address:
            raise BleError(
                f"no simulated device at {found.address!r}; the loopback address is {self.address}"
            )
        self.host.start_loop()
        if not self.host.twin.link_up:
            self.host.twin.reconnect()
        if self._link_listener is None:
            self._link_listener = self._on_link
            self.host.add_link_listener(self._link_listener)
        self._connected = True

    def _on_link(self, up: bool, reason: str) -> None:
        if not up and self._connected:
            self._connected = False
            self._disconnected(reason or "link dropped")

    async def disconnect(self) -> None:
        self._connected = False
        for fn in self._listeners:
            self.host.remove_notify_listener(fn)
        self._listeners.clear()
        if self._link_listener is not None:
            self.host.remove_link_listener(self._link_listener)
            self._link_listener = None
        await self.host.stop_loop()

    @property
    def is_connected(self) -> bool:
        return self._connected

    async def start_notify(self, char_uuid: str, callback: NotifyCallback) -> None:
        if not self._connected:
            raise BleError("not connected")
        uuid = char_uuid.lower()

        def listener(out: Outgoing) -> None:
            if out.char_uuid.lower() == uuid and self._connected:
                callback(uuid, out.data)

        self._listeners.append(listener)
        self.host.add_notify_listener(listener)

    async def write(self, char_uuid: str, data: bytes, response: bool = False) -> None:
        if not self._connected:
            raise BleError("not connected")
        self.host.write(char_uuid.lower(), bytes(data))

    async def read(self, char_uuid: str) -> bytes:
        if not self._connected:
            raise BleError("not connected")
        try:
            return self.host.read(char_uuid.lower())
        except (HostError, KeyError) as e:
            raise BleError(f"read of {char_uuid} failed: {e}") from e
