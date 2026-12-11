"""The neutral model every SDK target renders from.

It holds merged specs (platform and device), the scan filter and identify rules of each
platform and device, the capability map of each device and the conformance vectors built from
the spec examples. Nothing here is language specific: a target turns it into files.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass
class ScanFilter:
    """What an app passes to the Bluetooth scan: advertised services, and the extra services it
    must declare up front (Web Bluetooth ``optionalServices``) to read them after connecting."""

    services: list[str]
    optional_services: list[str]
    # Manufacturer data a real unit advertises: [{"companyIdentifier": int, "dataPrefix": [int]}].
    manufacturer_data: list[dict[str, Any]] = field(default_factory=list)
    # Advertised 16-bit services that name a category: [{"uuid": str, "category": str}].
    category_services: list[dict[str, str]] = field(default_factory=list)
    # False when real units do not advertise ``services`` (then it is in optional_services too).
    platform_service_advertised: bool = True


@dataclass
class PlatformModel:
    id: str
    name: str
    summary: str
    spec: dict[str, Any]
    scan: ScanFilter
    devices: list[str] = field(default_factory=list)
    source: str = ""  # spec file, relative to the root, for error messages


@dataclass
class DeviceModel:
    id: str
    name: str
    summary: str
    category: str
    platform: str
    maker: str
    status: str
    features: list[str]
    spec: dict[str, Any]  # merged with its platform
    identify: dict[str, Any] | None
    capabilities: dict[str, dict[str, Any]]
    vectors: list[dict[str, Any]]
    source: str = ""  # spec file, relative to the root, for error messages
    # Measures the device's spec supports (see sdkgen.measures), snake_case keys.
    measures: list[dict[str, Any]] = field(default_factory=list)


@dataclass
class SdkModel:
    platforms: list[PlatformModel]
    devices: list[DeviceModel]
    capability_ids: list[str]
    capability_summaries: dict[str, str]
    # The stand name map (stand/names.json): [{"suffix", "name", "category"}], file order.
    stand_names: list[dict[str, str]] = field(default_factory=list)
    measure_keys: list[str] = field(default_factory=list)
    settings_missing_text: str = ""
