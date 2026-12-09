"""Evaluate ``capabilities.yaml`` against a merged device spec.

A capability is available only when the device lists its feature AND every named requirement
(command, notification kind, enum value) exists in the merged spec. Requirements are by name,
never by bytes.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import yaml

CAPABILITIES_FILE = Path(__file__).with_name("capabilities.yaml")
# Strict order, so the lowest of several levels is always one definite value:
# verified > vendor-doc > community > unknown. (A community entry therefore outranks nothing
# but `unknown`: the lowest of {community, vendor-doc} is community.)
_RANK = {"verified": 4, "vendor-doc": 3, "community": 2, "unknown": 1}
_ALLOWED = {"summary", "feature", "commands", "notification_kinds", "enum_values"}


class CapabilityError(Exception):
    """capabilities.yaml is malformed."""


def load_definitions(path: Path = CAPABILITIES_FILE) -> dict[str, dict[str, Any]]:
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    caps = (data or {}).get("capabilities")
    if not isinstance(caps, dict) or not caps:
        raise CapabilityError(f"{path}: needs a non-empty 'capabilities' mapping")
    for cid, d in caps.items():
        extra = set(d) - _ALLOWED
        if extra:
            raise CapabilityError(f"{path}: {cid}: unknown key(s) {sorted(extra)}")
        if not isinstance(d.get("feature"), str):
            raise CapabilityError(f"{path}: {cid}: 'feature' is required")
    return caps


def lowest_confidence(levels: list[str]) -> str:
    """Lowest of the given confidence levels; ``unknown`` when there are none."""
    return min(levels, key=lambda c: _RANK[c]) if levels else "unknown"


def _fields_of(cmd: dict[str, Any], section: str) -> list[dict[str, Any]]:
    if section == "request":
        return (cmd.get("request") or {}).get("fields", [])
    resp = cmd.get("response") or {}
    out = list(resp.get("fields", []))
    for packet in resp.get("packets", []):
        out += packet.get("fields", [])
    return out


def _unknown_paths(prefix: str, fields: list[dict[str, Any]]) -> list[str]:
    """Dotted paths of fields (and nested record fields) whose confidence is unknown."""
    out: list[str] = []
    for f in fields:
        path = f"{prefix}.{f['name']}"
        if f.get("confidence") == "unknown":
            out.append(path)
        if f.get("type") == "records":
            out += _unknown_paths(path, f.get("fields", []))
    return out


def _relies_on_command(cmd: dict[str, Any]) -> tuple[list[str], list[str]]:
    """Confidence levels and unknown field paths of a command, its multi-packet block and every
    response packet kind."""
    name = cmd["name"]
    levels = [cmd["confidence"]]
    unknown = _unknown_paths(f"{name}.request", (cmd.get("request") or {}).get("fields", []))
    resp = cmd.get("response") or {}
    if resp.get("multi_packet"):
        levels.append(resp["multi_packet"]["confidence"])
    unknown += _unknown_paths(f"{name}.response", resp.get("fields", []))
    for packet in resp.get("packets", []):
        levels.append(packet["confidence"])
        unknown += _unknown_paths(f"{name}.{packet['kind']}", packet.get("fields", []))
    return levels, unknown


def evaluate(definition: dict[str, Any], spec: dict[str, Any]) -> dict[str, Any]:
    """The capability entry for one device: available, feature, commands, notifications,
    confidence (lowest among what it relies on), unknownFields and a reason when unavailable.

    Relied on: the commands (with their multi-packet block and every response packet kind), the
    notification and packet kind of each notification kind, and the listed enum fields.
    ``unknownFields`` lists the request or response fields among them whose own confidence is
    unknown, as dotted paths (``steps_history.slot.calories``).
    """
    commands = {c["name"]: c for c in spec.get("commands", [])}
    notifications = {n["name"]: n for n in spec.get("notifications", [])}
    feature = definition["feature"]
    reasons: list[str] = []
    levels: list[str] = []
    unknown: list[str] = []

    if feature not in spec.get("features", []):
        reasons.append(f"the device does not list the '{feature}' feature")

    for name in definition.get("commands", []):
        if name in commands:
            more_levels, more_unknown = _relies_on_command(commands[name])
            levels += more_levels
            unknown += more_unknown
        else:
            reasons.append(f"the spec has no command '{name}'")

    notification_names: list[str] = []
    for req in definition.get("notification_kinds", []):
        nname, kind = req["notification"], req["kind"]
        if nname not in notification_names:
            notification_names.append(nname)
        notif = notifications.get(nname)
        packet = None
        if notif is not None:
            packet = next(
                (p for p in (notif.get("response") or {}).get("packets", []) if p["kind"] == kind),
                None,
            )
        if packet is None:
            reasons.append(f"the spec has no notification kind '{nname}.{kind}'")
        else:
            levels += [notif["confidence"], packet["confidence"]]  # type: ignore[index]
            unknown += _unknown_paths(f"{nname}.{kind}", packet.get("fields", []))

    for req in definition.get("enum_values", []):
        cname, section, fname, value = req["command"], req["section"], req["field"], req["value"]
        where = f"{cname}.{section}.{fname}"
        cmd = commands.get(cname)
        field = None
        if cmd is not None:
            field = next(
                (f for f in _fields_of(cmd, section) if f["name"] == fname and f["type"] == "enum"),
                None,
            )
        if field is None or value not in (field.get("values") or {}).values():
            reasons.append(f"the spec has no enum value '{value}' in {where}")
        else:
            levels.append(field["confidence"])

    entry: dict[str, Any] = {
        "available": not reasons,
        "feature": feature,
        "commands": list(definition.get("commands", [])),
        "notifications": notification_names,
        "confidence": lowest_confidence(levels) if not reasons else "unknown",
        "unknownFields": list(dict.fromkeys(unknown)) if not reasons else [],
    }
    if reasons:
        entry["reason"] = "; ".join(reasons)
    return entry
