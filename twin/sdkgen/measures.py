"""Evaluate ``measures.yaml`` against a merged device spec.

A measure is listed for a device only when every command and enum value it names exists in the
spec. Its confidence is the lowest among the spec entries it relies on. No protocol bytes here.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

from moq1.sdkgen.capabilities import (
    _fields_of,
    _relies_on_command,
    lowest_confidence,
)

MEASURES_FILE = Path(__file__).with_name("measures.yaml")
_KINDS = {"continuous", "on_demand", "history", "settings_only"}
_BATTERY = {"low", "medium", "high"}
_ALLOWED = {
    "summary", "kind", "commands", "enum_values", "settings", "support_flag", "tags",
    "default_enabled_in_apps", "battery",
}  # fmt: skip


class MeasureError(Exception):
    """measures.yaml is malformed."""


def load_file(path: Path = MEASURES_FILE) -> dict[str, Any]:
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    measures = data.get("measures")
    if not isinstance(measures, dict) or not measures:
        raise MeasureError(f"{path}: needs a non-empty 'measures' mapping")
    for key, d in measures.items():
        extra = set(d) - _ALLOWED
        if extra:
            raise MeasureError(f"{path}: {key}: unknown key(s) {sorted(extra)}")
        if d.get("kind") not in _KINDS:
            raise MeasureError(f"{path}: {key}: kind must be one of {sorted(_KINDS)}")
        if d.get("battery") not in _BATTERY:
            raise MeasureError(f"{path}: {key}: battery must be one of {sorted(_BATTERY)}")
        st = d.get("settings")
        if st and st["command"] not in d.get("commands", []):
            raise MeasureError(f"{path}: {key}: settings.command must be in commands")
    return data


def load_definitions(path: Path = MEASURES_FILE) -> dict[str, dict[str, Any]]:
    return load_file(path)["measures"]


def missing_text(path: Path = MEASURES_FILE) -> str:
    return str(load_file(path).get("settings_missing_text", ""))


def evaluate(key: str, d: dict[str, Any], spec: dict[str, Any]) -> dict[str, Any] | None:
    """The entry of one measure for one device spec, or None when the spec lacks something."""
    commands = {c["name"]: c for c in spec.get("commands", [])}
    levels: list[str] = []
    unknown: list[str] = []
    for name in d.get("commands", []):
        if name not in commands:
            return None
        more_levels, more_unknown = _relies_on_command(commands[name])
        levels += more_levels
        unknown += more_unknown
    for req in d.get("enum_values", []) or []:
        cmd = commands.get(req["command"])
        field = None
        if cmd is not None:
            field = next(
                (
                    f
                    for f in _fields_of(cmd, req["section"])
                    if f["name"] == req["field"] and f["type"] == "enum"
                ),
                None,
            )
        if field is None or req["value"] not in (field.get("values") or {}).values():
            return None
        levels.append(field["confidence"])
    confidence = lowest_confidence(levels)
    settings = d.get("settings")
    return {
        "key": key,
        "summary": d["summary"],
        "kind": d["kind"],
        "commands": list(d.get("commands", [])),
        "settings": dict(settings) if settings else None,
        "support_flag": d.get("support_flag"),
        "tags": dict(d["tags"]),
        "default_enabled_in_apps": bool(d["default_enabled_in_apps"]),
        "battery": d["battery"],
        "confidence": confidence,
        "verified": confidence == "verified",
        "unknown_fields": list(dict.fromkeys(unknown)),
    }


def to_camel(entry: dict[str, Any]) -> dict[str, Any]:
    """The entry as the SDKs publish it (camelCase keys; same data)."""
    st = entry["settings"]
    return {
        "key": entry["key"],
        "summary": entry["summary"],
        "kind": entry["kind"],
        "commands": entry["commands"],
        "settings": None
        if st is None
        else {
            "command": st["command"],
            "enabledField": st["enabled_field"],
            "onValue": st["on_value"],
            "offValue": st["off_value"],
            "intervalField": st["interval_field"],
            "intervalChoices": st["interval_choices"],
        },
        "supportFlag": entry["support_flag"],
        "tags": entry["tags"],
        "defaultEnabledInApps": entry["default_enabled_in_apps"],
        "battery": entry["battery"],
        "confidence": entry["confidence"],
        "verified": entry["verified"],
        "unknownFields": entry["unknown_fields"],
    }


def measures_for(spec: dict[str, Any]) -> list[dict[str, Any]]:
    """Measures the device's merged spec supports, in catalogue order."""
    out = []
    for key, d in load_definitions().items():
        entry = evaluate(key, d, spec)
        if entry is not None:
            out.append(entry)
    return out
