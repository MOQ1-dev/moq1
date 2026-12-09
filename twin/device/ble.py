"""The Bluetooth LE client interface, shared by the real (bleak) and loopback (twin) clients.

Everything above this interface (``DeviceSession``, record, verify, the MCP real target) is
the same code for the real band and for ``--sim``. Implementations only move bytes; they know
no protocol. UUIDs are lower-case strings.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Callable
from dataclasses import dataclass, field

NotifyCallback = Callable[[str, bytes], None]  # (characteristic uuid, data)
DisconnectCallback = Callable[[str], None]  # (reason)


class BleError(Exception):
    """A Bluetooth problem: adapter off, permission denied, not found, not connected, timeout."""


@dataclass
class Found:
    """One advertisement seen during a scan."""

    address: str  # MAC address, or the CoreBluetooth UUID on macOS
    name: str | None
    rssi: int | None
    service_uuids: list[str] = field(default_factory=list)
    matches: bool = False  # advertises the service UUID the scan asked for

    def to_dict(self) -> dict:
        return {
            "address": self.address,
            "name": self.name,
            "rssi": self.rssi,
            "service_uuids": list(self.service_uuids),
            "matches": self.matches,
        }


class BleClient(ABC):
    """A GATT central for one peripheral at a time."""

    simulated: bool = False

    @abstractmethod
    async def scan(self, timeout: float, service_uuid: str | None) -> list[Found]:
        """Advertisements seen within ``timeout`` s; ``matches`` set for ``service_uuid``."""

    @abstractmethod
    async def connect(self, address: str, timeout: float) -> None:
        """Connect to ``address``; raises ``BleError`` on failure."""

    @abstractmethod
    async def disconnect(self) -> None:
        """Disconnect; safe to call when not connected."""

    @property
    @abstractmethod
    def is_connected(self) -> bool: ...

    @abstractmethod
    async def start_notify(self, char_uuid: str, callback: NotifyCallback) -> None:
        """Subscribe to notifications of one characteristic."""

    @abstractmethod
    async def write(self, char_uuid: str, data: bytes, response: bool = False) -> None:
        """Write to a characteristic (without response by default, like the community apps)."""

    @abstractmethod
    async def read(self, char_uuid: str) -> bytes:
        """Read a characteristic value."""

    def on_disconnect(self, callback: DisconnectCallback) -> None:  # noqa: B027 - optional hook
        """Register a callback for an unexpected disconnect (link drop)."""
        self._disconnect_cb = callback

    def _disconnected(self, reason: str) -> None:
        cb = getattr(self, "_disconnect_cb", None)
        if cb is not None:
            cb(reason)
