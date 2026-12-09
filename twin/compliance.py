"""Compliance checklist: load, validate and query ``docs/compliance/checklist.yaml``.

Not legal advice. The checklist is data behind the pages in ``docs/compliance/``; this module
serves it to the CLI (``moq1 compliance``) and the MCP tool ``compliance_checklist``.

Dates: YAML turns bare dates into date objects; they are converted to ISO strings before the
schema check, so both ``2026-12-09`` and ``"2026-12-09"`` are accepted.
"""

from __future__ import annotations

import copy
import datetime
import json
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator

from moq1.spec import SpecError, find_root, read_yaml

CHECKLIST = Path("docs") / "compliance" / "checklist.yaml"
SCHEMA = Path("docs") / "compliance" / "checklist.schema.json"
UNKNOWN = "unknown"
ALL = "all"
UNKNOWN_NOTE = "region unknown: strictest defaults apply"
REGIONS_SCHEMA = "moq1.privacy-regions.v1"
REGIONS_FILE = Path("apps") / "shared" / "privacy" / "regions.json"

# Regions whose answer also includes the regimes of another region (listed first).
INCLUDES: dict[str, list[str]] = {
    "us-wa": ["us"],
    "us-ca": ["us"],
    "us-other": ["us"],
}


class ComplianceError(Exception):
    """The checklist cannot be loaded, fails validation, or a region id is not in it."""


def _isoify(value: Any) -> Any:
    if isinstance(value, datetime.date | datetime.datetime):
        return value.isoformat()[:10]
    if isinstance(value, dict):
        return {k: _isoify(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_isoify(v) for v in value]
    return value


def _short(message: str, limit: int = 160) -> str:
    """Schema messages can quote a whole subtree; keep one line of it."""
    return message if len(message) <= limit else message[:limit] + "..."


def validate_checklist(data: Any, root: Path | None = None) -> list[str]:
    """Problems with the checklist (schema, then ids), as readable strings. Empty when valid."""
    try:
        schema = json.loads(((root or find_root()) / SCHEMA).read_text(encoding="utf-8"))
    except (SpecError, OSError, ValueError) as e:
        return [f"cannot read {SCHEMA}: {e}"]
    errors = sorted(
        Draft202012Validator(schema).iter_errors(_isoify(data)),
        key=lambda e: [str(p) for p in e.path],
    )
    problems = [
        f"{'/'.join(str(p) for p in e.absolute_path) or '(top)'}: {_short(e.message)}"
        for e in errors
    ]
    if problems:
        return problems
    seen: set[str] = set()
    for region in data["regions"]:
        for ident in [region["id"], *(g["id"] for g in region["regimes"])]:
            if ident in seen:
                problems.append(f"duplicate id {ident!r}")
            seen.add(ident)
    for rid, incs in INCLUDES.items():
        for r in [rid, *incs]:
            if r not in {x["id"] for x in data["regions"]}:
                problems.append(f"region {r!r} is required by the include mapping")
    return problems


def _read(root: Path | None) -> tuple[dict[str, Any], Path]:
    try:
        root = root or find_root()
        return _isoify(read_yaml(root / CHECKLIST)), root
    except (SpecError, OSError) as e:
        raise ComplianceError(str(e)) from e


def validate_file(root: Path | None = None) -> list[str]:
    """Problems with ``checklist.yaml`` itself."""
    data, root = _read(root)
    return validate_checklist(data, root)


def load(root: Path | None = None) -> dict[str, Any]:
    """The checklist (dates as ISO strings), validated; raises ``ComplianceError`` otherwise."""
    data, root = _read(root)
    problems = validate_checklist(data, root)
    if problems:
        raise ComplianceError(f"{CHECKLIST}: " + "; ".join(problems[:5]))
    return data


def region_ids(root: Path | None = None) -> list[str]:
    """Region ids in the checklist (``all`` and ``unknown`` are also accepted by ``checklist``)."""
    return [r["id"] for r in load(root)["regions"]]


def _region_view(region: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": region["id"],
        "name": region["name"],
        "app_defaults": copy.deepcopy(region["app_defaults"]),
        "regimes": copy.deepcopy(region["regimes"]),
    }


def _defaults(app_defaults: dict[str, Any]) -> dict[str, Any]:
    """The defaults an app starts from; export and delete are always offered."""
    return {
        "sharing": app_defaults["sharing"],
        "consent": app_defaults["consent"],
        "export": True,
        "delete": True,
        "rights_response_days": app_defaults["rights_response_days"],
        "min_age": app_defaults["min_age"],
        "notice_languages": list(app_defaults["notice_languages"]),
    }


def app_regions(root: Path | None = None) -> dict[str, Any]:
    """Content of ``apps/shared/privacy/regions.json``, built from the checklist."""
    data = load(root)
    by_id = {r["id"]: r for r in data["regions"]}
    return {
        "schema": REGIONS_SCHEMA,
        "source": CHECKLIST.as_posix(),
        "checklist_version": data["version"],
        "last_checked": data["last_checked"],
        "disclaimer": data["disclaimer"],
        "strictest": {
            "id": UNKNOWN,
            "name": "unknown (strictest defaults)",
            "regimes": [],
            "defaults": _defaults(data["strictest_defaults"]["app_defaults"]),
        },
        "regions": [
            {
                "id": r["id"],
                "name": r["name"],
                "regimes": [
                    {"id": g["id"], "name": g["name"], "page": g["page"]}
                    for p in [*INCLUDES.get(r["id"], []), r["id"]]
                    for g in by_id[p]["regimes"]
                ],
                "defaults": _defaults(r["app_defaults"]),
            }
            for r in data["regions"]
        ],
    }


def app_regions_text(root: Path | None = None) -> str:
    """``app_regions`` as the exact text of the generated file."""
    return json.dumps(app_regions(root), indent=2, ensure_ascii=False) + "\n"


def checklist(region: str, root: Path | None = None) -> dict[str, Any]:
    """Checklist for a region id, ``all``, or ``unknown`` (or empty) for the strictest defaults."""
    data = load(root)
    rid = (region or "").strip().lower()
    by_id = {r["id"]: r for r in data["regions"]}
    base = {"disclaimer": data["disclaimer"], "last_checked": data["last_checked"]}
    if rid in ("", UNKNOWN):
        return {
            "region": UNKNOWN,
            "note": UNKNOWN_NOTE,
            "strictest_defaults": copy.deepcopy(data["strictest_defaults"]),
            "regions": [_region_view(r) for r in data["regions"]],
            **base,
        }
    if rid == ALL:
        return {
            "region": ALL,
            "strictest_defaults": copy.deepcopy(data["strictest_defaults"]),
            "regions": [_region_view(r) for r in data["regions"]],
            **base,
        }
    if rid not in by_id:
        valid = ", ".join([*by_id, ALL, UNKNOWN])
        raise ComplianceError(f"unknown region {region!r}; valid ids: {valid}")
    regimes: list[dict[str, Any]] = []
    for r in [*INCLUDES.get(rid, []), rid]:
        regimes += copy.deepcopy(by_id[r]["regimes"])
    return {
        "region": rid,
        "name": by_id[rid]["name"],
        "app_defaults": copy.deepcopy(by_id[rid]["app_defaults"]),
        "regimes": regimes,
        **base,
    }


def to_text(result: dict[str, Any]) -> str:
    """Readable summary of a ``checklist`` result, ending with the disclaimer."""
    lines: list[str] = []
    if "strictest_defaults" in result:
        if result.get("note"):
            lines.append(result["note"])
        sd = result["strictest_defaults"]
        lines += [f"strictest defaults: {sd['summary']}"]
        lines += [f"  - {item}" for item in sd["must_do"]]
        lines += [f"  app defaults: {_defaults_text(sd['app_defaults'])}"]
        for r in result["regions"]:
            lines += ["", f"== {r['name']} ({r['id']}) =="]
            lines += [f"app defaults: {_defaults_text(r['app_defaults'])}"]
            for g in r["regimes"]:
                lines += _regime_text(g)
    else:
        lines.append(f"== {result['name']} ({result['region']}) ==")
        lines.append(f"app defaults: {_defaults_text(result['app_defaults'])}")
        for g in result["regimes"]:
            lines += _regime_text(g)
    lines += ["", f"last checked: {result['last_checked']}", result["disclaimer"]]
    return "\n".join(lines)


def _defaults_text(d: dict[str, Any]) -> str:
    days = d["rights_response_days"]
    age = d["min_age"]
    langs = ", ".join(d["notice_languages"]) or "none required"
    return (
        f"sharing {d['sharing']}, consent {d['consent']}, "
        f"rights response {'unspecified' if days is None else f'{days} days'}, "
        f"minimum age {'unspecified' if age is None else age}, notice languages {langs}"
    )


def _regime_text(g: dict[str, Any]) -> list[str]:
    lines = ["", f"{g['name']} [{g['id']}]", f"  health data: {g['health_data']}"]
    lines += [f"  applies when: {t}" for t in g["applies_when"]]
    lines += [f"  does not apply when: {t}" for t in g.get("does_not_apply_when", [])]
    for group, items in g["must_do"].items():
        lines += [f"  {group}: {item}" for item in items]
    lines += [f"  source: {s['title']} {s['url']}" for s in g["sources"]]
    lines += [f"  page: docs/compliance/{g['page']}", f"  last checked: {g['last_checked']}"]
    return lines
