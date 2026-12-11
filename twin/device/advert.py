"""The advertisement a twin sends, built from the spec's ``advertising`` section.

Used by the loopback client (``--sim``) and the android emulator bridge, so both advertise the way
a real unit does: manufacturer data and the category's 16-bit service, not the platform service.
Nothing here knows a byte value of its own: ids, prefixes and services come from the spec.
"""

from __future__ import annotations

import hashlib
from collections.abc import Mapping
from typing import Any

from moq1.spec import advertising

AD_FLAGS = 0x01
AD_COMPLETE_16BIT_SERVICES = 0x03
AD_MANUFACTURER = 0xFF
FLAGS_VALUE = 0x06  # general discoverable, no classic bluetooth
_BASE_SUFFIX = "-0000-1000-8000-00805f9b34fb"


def stable_address(device_id: str) -> str:
    """A random static address (top two bits of the first byte set) derived from the device id,
    so every device keeps its own address across runs."""
    raw = bytearray(hashlib.sha256(f"moq1:{device_id}".encode()).digest()[:6])
    raw[0] |= 0xC0
    return ":".join(f"{b:02X}" for b in raw)


def address_tail(address: str) -> bytes:
    """The last two bytes of a ``AA:BB:CC:DD:EE:FF`` address."""
    return bytes.fromhex(address.replace(":", ""))[-2:]


def manufacturer_data(
    spec: Mapping[str, Any], device_id: str, address: str | None = None
) -> dict[int, bytes]:
    """``{company_id: payload}`` for the twin: the spec's prefix, 4 bytes derived from the device
    id and the last two bytes of ``address`` (a Bluetooth address, as the android bridge uses).
    Without one, those bytes are the tail of ``stable_address(device_id)``: the loopback's own
    address is not a Bluetooth address, so it has none to match. Empty when the spec lists no
    manufacturer data."""
    rules = advertising.rules(spec)
    if not rules.manufacturer:
        return {}
    rule = rules.manufacturer[0]
    middle = hashlib.sha256(f"moq1:{device_id}:advert".encode()).digest()[:4]
    tail = address_tail(address or stable_address(device_id))
    return {rule.company_id: rule.prefix + middle + tail}


def category_service(spec: Mapping[str, Any]) -> str | None:
    """The 16-bit service (full UUID) the twin's own category advertises, if the spec says."""
    category = spec.get("category")
    return advertising.category_service(spec, category) if category else None


def _uuid16(uuid: str) -> int:
    low = uuid.lower()
    if not (low.startswith("0000") and low.endswith(_BASE_SUFFIX)):
        raise ValueError(f"{uuid} is not a 16-bit service uuid")
    return int(low[4:8], 16)


def _record(ad_type: int, body: bytes) -> bytes:
    return bytes([len(body) + 1, ad_type]) + body


def advertising_data(spec: Mapping[str, Any], device_id: str, address: str | None = None) -> bytes:
    """The advertising payload: flags, the category's 16-bit service, manufacturer data.

    It must fit 31 bytes, which is why the 128-bit platform service is not in it."""
    out = _record(AD_FLAGS, bytes([FLAGS_VALUE]))
    service = category_service(spec)
    if service:
        out += _record(AD_COMPLETE_16BIT_SERVICES, _uuid16(service).to_bytes(2, "little"))
    for company_id, payload in manufacturer_data(spec, device_id, address).items():
        out += _record(AD_MANUFACTURER, company_id.to_bytes(2, "little") + payload)
    if len(out) > 31:
        raise ValueError(f"the advertisement is {len(out)} bytes; the limit is 31")
    return out
