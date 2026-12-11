"""The stand name map: friendly names for the real devices at the stand.

A real unit advertises a local name that ends in 4 hex digits (the last two bytes of its
address). The part before them is a maker model code that must not be shown to a visitor, so
every client shows a friendly name instead, read from ``stand/names.json`` (one file for the
bridge, the CLI, the MCP server, the web apps, the SDKs and the android apps).

A listed suffix gives its name (``moq1 ring 1``). A device of the family that is not listed shows
as ``moq1 band · XXXX`` or ``moq1 ring · XXXX`` (its category), or ``moq1 device · XXXX`` when the
category is unknown. An empty suffix is a slot to fill in later and matches nothing. Devices
outside the family are never renamed: callers only ask about devices that matched the spec's
advertising rules.
"""

from __future__ import annotations

import json
import logging
import re
from pathlib import Path
from typing import Any

from moq1.spec.loader import SpecError, find_root

log = logging.getLogger("moq1.names")

NAMES_FILE = "stand/names.json"
CATEGORIES = ("band", "ring")
_TAIL = re.compile(r"[0-9A-Fa-f]{4}$")
_SUFFIX = re.compile(r"[0-9A-Fa-f]{4}")
_cache: dict[str, list[dict[str, str]]] = {}


def validate(data: Any) -> list[str]:
    """Problems with a names file (an empty list when it is fine)."""
    if not isinstance(data, dict) or not isinstance(data.get("devices"), list):
        return ["the top level must be an object with a 'devices' list"]
    problems: list[str] = []
    seen: set[str] = set()
    names: set[str] = set()
    for i, d in enumerate(data["devices"]):
        where = f"devices[{i}]"
        if not isinstance(d, dict) or set(d) != {"suffix", "name", "category"}:
            problems.append(f"{where}: needs exactly suffix, name and category")
            continue
        suffix, name, category = d["suffix"], d["name"], d["category"]
        if not isinstance(suffix, str) or not (suffix == "" or _SUFFIX.fullmatch(suffix)):
            problems.append(f"{where}: suffix must be 4 hex characters or empty")
        elif suffix:
            if suffix.upper() in seen:
                problems.append(f"{where}: suffix {suffix.upper()} is listed twice")
            seen.add(suffix.upper())
        if not isinstance(name, str) or not name.startswith("moq1 ") or name != name.lower():
            problems.append(f"{where}: name must be lowercase and start with 'moq1 '")
        elif name in names:
            problems.append(f"{where}: name {name!r} is listed twice")
        else:
            names.add(name)
        if category not in CATEGORIES:
            problems.append(f"{where}: category must be one of {', '.join(CATEGORIES)}")
    return problems


def load(root: Path | None = None) -> list[dict[str, str]]:
    """The listed devices (suffix, name, category). No file or a bad file gives an empty list,
    so a missing map never stops a scan: unknown devices then show their generic names."""
    try:
        path = (root or find_root()) / NAMES_FILE
    except SpecError:
        return []
    key = str(path)
    if key not in _cache:
        entries: list[dict[str, str]] = []
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
            problems = validate(data)
            if problems:
                log.warning("%s is not valid (%s); using generic names", path, problems[0])
            else:
                entries = [dict(d) for d in data["devices"]]
        except (OSError, ValueError):
            log.debug("no stand name map at %s", path)
        _cache[key] = entries
    return _cache[key]


def suffix_of(advertised_name: str | None) -> str | None:
    """The last 4 hex characters of an advertised name, upper case; None when it has none."""
    m = _TAIL.search(advertised_name or "")
    return m.group(0).upper() if m else None


def _generic(category: str | None) -> str:
    return f"moq1 {category if category in CATEGORIES else 'device'}"


def friendly_name(advertised_name: str | None, category: str | None = None) -> str | None:
    """The friendly name of a device of the family; None when the name has no 4-hex suffix.

    ``category`` is what the advertisement said (band, ring or None)."""
    suffix = suffix_of(advertised_name)
    if suffix is None:
        return None
    for d in load():
        if d["suffix"] and d["suffix"].upper() == suffix:
            return d["name"]
    return f"{_generic(category)} · {suffix}"


def display_name(advertised_name: str | None, category: str | None = None) -> str:
    """What to show for a device of the family: its friendly name, or the generic one without
    a suffix when the advertised name has none (never the advertised name itself)."""
    return friendly_name(advertised_name, category) or _generic(category)


PREFIX = "moq1 "


def _norm(text: str | None) -> str:
    """Any case, trimmed, runs of whitespace collapsed to one space."""
    return " ".join((text or "").split()).casefold()


def _forms(name: str | None) -> set[str]:
    """A friendly name as a selector can write it: in full ("moq1 ring 1") or as on the sticker
    ("ring 1")."""
    full = _norm(name)
    if not full:
        return set()
    return {full, full.removeprefix(PREFIX)}


def listed_category(selector: str | None) -> str | None:
    """The category of the listed device a ``--name`` selector names (friendly name in full or
    without "moq1 ", or suffix), or None when it names no listed device."""
    want = _norm(selector)
    for d in load() if want else []:
        if want in _forms(d["name"]) or (d["suffix"] and want == d["suffix"].casefold()):
            return d["category"]
    return None


def selects(selector: str | None, advertised_name: str | None, category: str | None = None) -> bool:
    """Does ``--name`` ``selector`` pick this device of the family? It does when it is the
    advertised name (exact, any case), the friendly name (with or without "moq1 "), or the 4-hex
    suffix."""
    want = _norm(selector)
    if not want:
        return False
    if _norm(advertised_name) == want:
        return True
    suffix = suffix_of(advertised_name)
    if suffix is None:
        return False
    return want == suffix.casefold() or want in _forms(friendly_name(advertised_name, category))
