"""What a device advertises, read from the spec's ``advertising`` section.

One place for the discovery rules every client uses (the Mac bridge's scan, the SDK generators,
the twin's own advertisement): a device matches when its advertisement carries the platform's
service, one of the advertised 16-bit services, or manufacturer data with the listed company id
and payload prefix. The advertised 16-bit service tells the category (band or ring).
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class ManufacturerRule:
    company_id: int
    prefix: bytes


@dataclass
class AdvertisingRules:
    platform_service: str  # the default framing's write service (lower case)
    platform_service_advertised: bool
    manufacturer: list[ManufacturerRule] = field(default_factory=list)
    services: dict[str, str] = field(default_factory=dict)  # uuid (lower case) -> category


@dataclass
class AdvertMatch:
    """Why an advertisement matched, and the category its 16-bit service names (if any)."""

    by: list[str]  # "service", "manufacturer_data", "category_service"
    category: str | None


def _hex(text: str) -> bytes:
    return bytes.fromhex("".join(str(text).split()))


def platform_service(spec: Mapping[str, Any]) -> str:
    framing = spec["framings"][spec["default_framing"]]
    name = framing["write"].split(".")[0]
    for svc in (spec.get("gatt") or {}).get("services") or []:
        if svc["name"] == name:
            return str(svc["uuid"]).lower()
    raise KeyError(f"framing write service {name!r} is not in gatt")


def rules(spec: Mapping[str, Any]) -> AdvertisingRules:
    """The discovery rules of a platform or merged device spec."""
    adv = spec.get("advertising") or {}
    return AdvertisingRules(
        platform_service=platform_service(spec),
        platform_service_advertised=bool(adv.get("platform_service_advertised", True)),
        manufacturer=[
            ManufacturerRule(int(m["company_id"]), _hex(m["data_prefix"]))
            for m in adv.get("manufacturer_data") or []
        ],
        services={str(s["uuid"]).lower(): s["category"] for s in adv.get("services") or []},
    )


def category_service(spec: Mapping[str, Any], category: str) -> str | None:
    """The 16-bit service (full UUID) a device of ``category`` advertises, if the spec says."""
    for uuid, cat in rules(spec).services.items():
        if cat == category:
            return uuid
    return None


def classify(
    spec: Mapping[str, Any],
    service_uuids: Iterable[str],
    manufacturer_data: Mapping[int, bytes] | None = None,
) -> AdvertMatch | None:
    """Match one advertisement against the spec's rules; None when it is not this platform."""
    r = rules(spec)
    uuids = {str(u).lower() for u in service_uuids}
    by: list[str] = []
    if r.platform_service in uuids:
        by.append("service")
    for m in r.manufacturer:
        data = (manufacturer_data or {}).get(m.company_id)
        if data is not None and bytes(data).startswith(m.prefix):
            by.append("manufacturer_data")
            break
    cats = [cat for uuid, cat in r.services.items() if uuid in uuids]
    if cats:
        by.append("category_service")
    if not by:
        return None
    return AdvertMatch(by=by, category=cats[0] if len(cats) == 1 else None)
