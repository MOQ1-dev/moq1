"""Load spec YAML and resolve ``extends`` (device -> platform).

Merge rules (a device adds or overrides only what differs from its platform):
- scalar top-level keys: the device value wins;
- ``sources``, ``framings``: dict merge, device entries replace platform entries with the same key;
- ``gatt.services``, ``commands``, ``notifications``: merged by ``name``; a device entry replaces
  the platform entry with the same name entirely; new names are appended in device order;
- ``remove``: ``{commands: [...], notifications: [...]}`` drops inherited entries by name;
- ``edge_cases``, ``gaps``: platform list followed by device list.
- ``verified``: a device-only list of ``{target, date, report}`` written by ``moq1 device verify``;
  after merging, each resolving target gets ``confidence: verified`` and a ``verification`` source.
The merged spec keeps ``kind: device`` and gains ``platform: <platform id>``.
"""

from __future__ import annotations

import copy
import os
from pathlib import Path
from typing import Any

import yaml

PLATFORM_FILE = "platform.yaml"
DEVICE_FILE = "device.yaml"
_DICT_MERGE = ("sources", "framings")
_NAMED_LISTS = ("commands", "notifications")
_CONCAT_LISTS = ("edge_cases", "gaps")


class SpecError(Exception):
    """A spec cannot be loaded (missing file, bad YAML, unknown platform)."""


def find_root(start: Path | None = None) -> Path:
    """Directory holding ``platforms/`` and ``devices/``.

    Order: ``$MOQ1_ROOT``, then the current directory and its parents, then the source checkout
    this package was installed from (editable installs).
    """
    env = os.environ.get("MOQ1_ROOT")
    if env:
        return Path(env).resolve()
    candidates = [start or Path.cwd()]
    candidates += list(candidates[0].resolve().parents)
    candidates.append(Path(__file__).resolve().parents[2])
    for c in candidates:
        if (c / "platforms").is_dir() and (c / "devices").is_dir():
            return c
    raise SpecError("cannot find platforms/ and devices/; run inside the repo or set MOQ1_ROOT")


def read_yaml(path: Path) -> dict[str, Any]:
    try:
        data = yaml.safe_load(Path(path).read_text(encoding="utf-8"))
    except FileNotFoundError as e:
        raise SpecError(f"{path}: file not found") from e
    except yaml.YAMLError as e:
        raise SpecError(f"{path}: invalid YAML: {e}") from e
    if not isinstance(data, dict):
        raise SpecError(f"{path}: top level must be a mapping")
    return data


def platform_path(platform_id: str, root: Path | None = None) -> Path:
    return (root or find_root()) / "platforms" / platform_id / PLATFORM_FILE


def list_platforms(root: Path | None = None) -> list[Path]:
    return sorted((root or find_root()).glob(f"platforms/*/{PLATFORM_FILE}"))


def list_devices(root: Path | None = None) -> list[Path]:
    return sorted((root or find_root()).glob(f"devices/*/*/{DEVICE_FILE}"))


def device_path(device_id: str, root: Path | None = None) -> Path:
    matches = [p for p in list_devices(root) if p.parent.name == device_id]
    if not matches:
        raise SpecError(f"unknown device id {device_id!r}")
    if len(matches) > 1:
        raise SpecError(f"device id {device_id!r} exists in several categories: {matches}")
    return matches[0]


def _merge_named(base: list[dict], over: list[dict], drop: set[str]) -> list[dict]:
    out = [copy.deepcopy(e) for e in base if e.get("name") not in drop]
    index = {e.get("name"): i for i, e in enumerate(out)}
    for e in over:
        if e.get("name") in index:
            out[index[e["name"]]] = copy.deepcopy(e)
        else:
            index[e.get("name")] = len(out)
            out.append(copy.deepcopy(e))
    return out


def merge_spec(platform: dict[str, Any], device: dict[str, Any]) -> dict[str, Any]:
    """Merge a device spec over its platform spec (see module docstring)."""
    merged = copy.deepcopy(platform)
    remove = device.get("remove") or {}
    for key, value in device.items():
        if key == "remove":
            continue
        if key in _DICT_MERGE:
            merged[key] = {**merged.get(key, {}), **copy.deepcopy(value)}
        elif key in _NAMED_LISTS:
            merged[key] = _merge_named(merged.get(key, []), value, set(remove.get(key, [])))
        elif key in _CONCAT_LISTS:
            merged[key] = merged.get(key, []) + copy.deepcopy(value)
        elif key == "gatt":
            services = _merge_named(
                merged.get("gatt", {}).get("services", []), value.get("services", []), set()
            )
            merged["gatt"] = {
                **merged.get("gatt", {}),
                **copy.deepcopy(value),
                "services": services,
            }
        else:
            merged[key] = copy.deepcopy(value)
    for key in _NAMED_LISTS:  # removals apply even when the device does not list the key
        if key in remove and key not in device:
            merged[key] = _merge_named(merged.get(key, []), [], set(remove[key]))
    merged["kind"] = "device"
    merged["platform"] = platform["id"]
    apply_verified(merged)
    return merged


def _named(items: list[dict] | None, name: str) -> dict | None:
    return next((i for i in items or [] if i.get("name") == name), None)


def resolve_target(spec: dict[str, Any], target: str) -> dict[str, Any] | None:
    """The spec node a ``verified:`` target names, or None when it does not resolve.

    Grammar: ``command:<name>``, ``field:<command>.<request|response>[.<packet kind>].<field>``,
    ``service:<name>``, ``char:<service>.<char>``, ``framing:<name>``, ``checksum:<framing>``.
    """
    scheme, _, rest = str(target).partition(":")
    parts = rest.split(".")
    if not rest or "" in parts:
        return None
    if scheme == "command" and len(parts) == 1:
        return _named(spec.get("commands"), rest) or _named(spec.get("notifications"), rest)
    if scheme == "service" and len(parts) == 1:
        return _named((spec.get("gatt") or {}).get("services"), rest)
    if scheme == "char" and len(parts) == 2:
        svc = _named((spec.get("gatt") or {}).get("services"), parts[0])
        return _named((svc or {}).get("characteristics"), parts[1])
    if scheme == "framing" and len(parts) == 1:
        return (spec.get("framings") or {}).get(rest)
    if scheme == "checksum" and len(parts) == 1:
        return ((spec.get("framings") or {}).get(rest) or {}).get("checksum")
    if scheme == "field" and len(parts) in (3, 4) and parts[1] in ("request", "response"):
        cmd = _named(spec.get("commands"), parts[0]) or _named(spec.get("notifications"), parts[0])
        if cmd is None:
            return None
        block = cmd.get(parts[1]) or {}
        if len(parts) == 4:
            if parts[1] != "response":
                return None
            block = _named_kind(block.get("packets"), parts[2]) or {}
        elif parts[1] == "response" and block.get("packets"):
            return None  # a multi-packet answer needs the packet kind in the path
        return _named(block.get("fields"), parts[-1])
    return None


def _named_kind(items: list[dict] | None, kind: str) -> dict | None:
    return next((i for i in items or [] if i.get("kind") == kind), None)


def apply_verified(spec: dict[str, Any]) -> None:
    """Apply the device's ``verified:`` list to a merged spec (in place).

    Every target that resolves gets ``confidence: verified`` and a synthesized source of kind
    ``verification`` (``verification-<date>``; a second report on the same date gets ``-2``...).
    Targets that do not resolve are left alone; ``moq1 validate`` reports them.
    """
    entries = [e for e in spec.get("verified") or [] if isinstance(e, dict)]
    keys: dict[tuple[str, str], str] = {}
    per_date: dict[str, int] = {}
    for e in sorted(
        entries, key=lambda e: (str(e.get("date")), str(e.get("report")), str(e.get("target")))
    ):
        date, report = str(e.get("date")), str(e.get("report"))
        node = resolve_target(spec, str(e.get("target")))
        if node is None:
            continue
        if (date, report) not in keys:
            n = per_date[date] = per_date.get(date, 0) + 1
            keys[(date, report)] = f"verification-{date}" + (f"-{n}" if n > 1 else "")
            spec.setdefault("sources", {})[keys[(date, report)]] = {
                "kind": "verification",
                "title": f"moq1 device verify on the real device, {date}",
                "url": report,
            }
        key = keys[(date, report)]
        node["confidence"] = "verified"
        cited = node.setdefault("source", [])
        if key not in cited:
            cited.append(key)


def load_spec(path: Path, root: Path | None = None) -> dict[str, Any]:
    """Load one spec file; a device spec is merged with the platform it extends."""
    path = Path(path)
    data = read_yaml(path)
    parent = data.get("extends")
    if not parent:
        return data
    root = root or _root_for(path)
    ppath = platform_path(parent, root)
    if not ppath.is_file():
        raise SpecError(f"{path}: extends unknown platform {parent!r} (no {ppath})")
    return merge_spec(read_yaml(ppath), data)


def load_device(device_id: str, root: Path | None = None) -> dict[str, Any]:
    root = root or find_root()
    return load_spec(device_path(device_id, root), root)


def _root_for(path: Path) -> Path:
    # devices/<category>/<id>/device.yaml -> repo root is three levels up
    resolved = path.resolve()
    if resolved.name == DEVICE_FILE and len(resolved.parents) >= 4:
        candidate = resolved.parents[3]
        if (candidate / "platforms").is_dir():
            return candidate
    return find_root(resolved.parent)
