"""The Bluetooth LE client interface, shared by the real (bleak) and loopback (twin) clients.

Everything above this interface (``DeviceSession``, record, verify, the MCP real target) is
the same code for the real band and for ``--sim``. Implementations only move bytes; they know
no protocol. UUIDs are lower-case strings.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from moq1.spec import names

NotifyCallback = Callable[[str, bytes], None]  # (characteristic uuid, data)
DisconnectCallback = Callable[[str], None]  # (reason)


class BleError(Exception):
    """A Bluetooth problem: adapter off, permission denied, not found, not connected, timeout.

    ``detail`` is extra text for a person at a terminal that may hold device-supplied strings
    (advertised names). It is shown in text mode only, never put into JSON output."""

    def __init__(self, message: str = "", detail: str | None = None):
        super().__init__(message)
        self.detail = detail


@dataclass
class Found:
    """One advertisement seen during a scan."""

    address: str  # MAC address, or the CoreBluetooth UUID on macOS
    name: str | None
    rssi: int | None
    service_uuids: list[str] = field(default_factory=list)
    matches: bool = False  # the advertisement fits the spec's discovery rules
    # what the advertisement carried, so the session can classify it against the spec
    manufacturer_data: dict[int, bytes] = field(default_factory=dict)
    category: str | None = None  # "band" or "ring" when the advertised 16-bit service says so
    matched_by: list[str] = field(default_factory=list)  # "service", "manufacturer_data", ...
    # the client's own handle for connecting (a bleak BLEDevice); never serialised
    handle: Any = field(default=None, repr=False, compare=False)
    fresh: bool = False  # came from `BleClient.find`: just sighted, connect through it at once
    held: bool = False  # already connected to the host (no advertisement, so no category)

    @property
    def label(self) -> str | None:
        """The name to show: the friendly name (stand name map) for a device of the family,
        never its advertised name; the advertised name only for a device outside the family."""
        if self.matches:
            return names.display_name(self.name, self.category)
        return self.name

    def to_dict(self) -> dict:
        return {
            "address": self.address,
            "name": self.label,
            "rssi": self.rssi,
            "service_uuids": list(self.service_uuids),
            "matches": self.matches,
            "category": self.category,
            "matched_by": list(self.matched_by),
        }


class BleClient(ABC):
    """A GATT central for one peripheral at a time."""

    simulated: bool = False

    @abstractmethod
    async def scan(self, timeout: float, service_uuid: str | None) -> list[Found]:
        """Advertisements seen within ``timeout`` s, with their service uuids, manufacturer data
        and the client's connect handle. ``matches`` is only a hint here (``service_uuid`` seen);
        the session classifies every advertisement against the spec."""

    @abstractmethod
    async def find(
        self, predicate: Callable[[Found], bool], timeout: float, service_uuid: str | None = None
    ) -> Found | None:
        """The first advertisement the predicate accepts, in a single scan that stops there;
        None when none was seen within ``timeout`` s. The result is marked ``fresh``."""

    async def find_held(self, service_uuid: str | None) -> list[Found]:
        """Devices with ``service_uuid`` that the host already holds connected (so they do not
        advertise); the session asks when a fresh scan found no match. Marked ``fresh``: connect
        goes straight through their handle. Default: none (only the mac bridge has any)."""
        return []

    @abstractmethod
    async def connect(self, found: Found, timeout: float) -> None:
        """Connect to a device from a scan that just ran; raises ``BleError`` on failure.

        Always pass the ``Found`` of a fresh scan: on macOS the address is an identifier that
        changes between scans, so the scan's own handle is what connects."""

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
