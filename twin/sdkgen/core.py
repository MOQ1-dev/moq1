"""Discover platforms and devices, build the neutral model, hand it to a target.

``generate`` writes the files, ``check`` compares them with the disk (stale, missing and extra
files all fail, the same rules as ``moq1 docs --check``). Output is deterministic: no
timestamps, LF line endings, spec order preserved.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from moq1.sdkgen.capabilities import evaluate, load_definitions
from moq1.sdkgen.errors import SdkError
from moq1.sdkgen.measures import load_definitions as load_measures
from moq1.sdkgen.measures import measures_for, missing_text
from moq1.sdkgen.model import DeviceModel, PlatformModel, ScanFilter, SdkModel
from moq1.sdkgen.targets import TARGETS, Target
from moq1.sdkgen.vectors import build_vectors
from moq1.spec import (
    SpecError,
    advertising,
    find_root,
    list_devices,
    list_platforms,
    load_spec,
    names,
    read_yaml,
)

_SPEC_FAULTS = (ValueError, KeyError, IndexError, TypeError)


def _fault(source: str, e: Exception) -> SdkError:
    """An unexpected problem while reading one spec file, named after that file."""
    detail = f"missing {e} in the spec" if isinstance(e, KeyError) else f"{type(e).__name__}: {e}"
    return SdkError(f"{source}: {detail}")


@dataclass
class Report:
    """Differences between the rendered files and the disk."""

    stale: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)
    extra: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not (self.stale or self.missing or self.extra)


def get_target(name: str) -> Target:
    if name not in TARGETS:
        raise SdkError(f"unknown target {name!r}; available: {', '.join(sorted(TARGETS))}")
    return TARGETS[name]()


def _services(spec: dict[str, Any]) -> list[tuple[str, str]]:
    return [(s["name"], s["uuid"].lower()) for s in (spec.get("gatt") or {}).get("services", [])]


def _scan_filter(platform: dict[str, Any], device_specs: list[dict[str, Any]]) -> ScanFilter:
    """Primary services: the service of the default framing's write characteristic (the twin
    advertises it). Optional: every other service of the platform and of its devices, so they
    can be read after connecting, and the primary one too when real units do not advertise it
    (a device found by its manufacturer data or category service can then still use it).
    Manufacturer data and category services come from the spec's ``advertising`` section."""
    framing = platform["framings"][platform["default_framing"]]
    primary_name = framing["write"].split(".")[0]
    by_name = dict(_services(platform))
    if primary_name not in by_name:
        raise SdkError(f"{platform['id']}: framing write service {primary_name!r} is not in gatt")
    primary = [by_name[primary_name]]
    every: list[str] = [u for _, u in _services(platform)]
    for spec in device_specs:
        every += [u for _, u in _services(spec) if u not in every]
    rules = advertising.rules(platform)
    optional = [u for u in every if not rules.platform_service_advertised or u not in primary]
    return ScanFilter(
        services=primary,
        optional_services=optional,
        manufacturer_data=[
            {"companyIdentifier": m.company_id, "dataPrefix": list(m.prefix)}
            for m in rules.manufacturer
        ],
        category_services=[{"uuid": u, "category": c} for u, c in rules.services.items()],
        platform_service_advertised=rules.platform_service_advertised,
    )


def _identify(spec: dict[str, Any]) -> dict[str, Any] | None:
    idn = spec.get("identify")
    if not idn:
        return None
    return {
        "name_prefixes": list(idn.get("name_prefixes", [])),
        "hardware_revision_prefixes": list(idn.get("hardware_revision_prefixes", [])),
        "confidence": idn["confidence"],
        "source": list(idn["source"]),
    }


def build_model(root: Path | None = None) -> SdkModel:
    """Load every platform and device under ``root`` (merged by the shared loader)."""
    try:
        root = (root or find_root()).resolve()
        if not (root / "platforms").is_dir() or not (root / "devices").is_dir():
            raise SpecError(f"{root}: no platforms/ and devices/ folders")
    except SpecError as e:
        raise SdkError(str(e)) from e

    def rel(path: Path) -> str:
        return path.resolve().relative_to(root).as_posix()

    platform_specs: dict[str, tuple[str, dict[str, Any]]] = {}
    for path in list_platforms(root):
        try:
            spec = read_yaml(path)
            platform_specs[spec["id"]] = (rel(path), spec)
        except SpecError as e:
            raise SdkError(str(e)) from e
        except _SPEC_FAULTS as e:
            raise _fault(rel(path), e) from e
    loaded: list[tuple[str, dict[str, Any]]] = []
    for path in list_devices(root):
        try:
            loaded.append((rel(path), load_spec(path, root)))
        except SpecError as e:
            raise SdkError(str(e)) from e
        except _SPEC_FAULTS as e:
            raise _fault(rel(path), e) from e

    ids = [s["id"] for _, s in loaded]
    dup = sorted({i for i in ids if ids.count(i) > 1})
    if dup:
        raise SdkError(f"device id(s) used more than once: {', '.join(dup)}")
    loaded.sort(key=lambda item: item[1]["id"])

    definitions = load_definitions()
    devices = []
    for source, s in loaded:
        try:
            devices.append(
                DeviceModel(
                    id=s["id"],
                    name=s["name"],
                    summary=s["summary"],
                    category=s["category"],
                    platform=s["platform"],
                    maker=s["maker"],
                    status=s["status"],
                    features=list(s.get("features", [])),
                    spec=s,
                    identify=_identify(s),
                    capabilities={cid: evaluate(d, s) for cid, d in definitions.items()},
                    vectors=build_vectors(s),
                    source=source,
                    measures=measures_for(s),
                )
            )
        except SdkError as e:
            raise SdkError(f"{source}: {e}") from e
        except _SPEC_FAULTS as e:
            raise _fault(source, e) from e
    platforms = []
    for pid in sorted(platform_specs):
        source, spec = platform_specs[pid]
        mine = [d for d in devices if d.platform == pid]
        try:
            platforms.append(
                PlatformModel(
                    id=pid,
                    name=spec["name"],
                    summary=spec["summary"],
                    spec=spec,
                    scan=_scan_filter(spec, [d.spec for d in mine]),
                    devices=[d.id for d in mine],
                    source=source,
                )
            )
        except SdkError as e:
            raise SdkError(f"{source}: {e}") from e
        except _SPEC_FAULTS as e:
            raise _fault(source, e) from e
    return SdkModel(
        platforms=platforms,
        devices=devices,
        capability_ids=list(definitions),
        capability_summaries={cid: d.get("summary", "") for cid, d in definitions.items()},
        stand_names=_stand_names(root),
        measure_keys=list(load_measures()),
        settings_missing_text=missing_text(),
    )


def _stand_names(root: Path) -> list[dict[str, str]]:
    """The stand name map as listed in ``stand/names.json`` (none: an empty map); a malformed
    file stops the generation, so it is never silently left out of the SDKs."""
    path = root / names.NAMES_FILE
    if not path.is_file():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise SdkError(f"{names.NAMES_FILE}: {e}") from e
    problems = names.validate(data)
    if problems:
        raise SdkError(f"{names.NAMES_FILE}: {problems[0]}")
    return [
        {"suffix": d["suffix"].upper(), "name": d["name"], "category": d["category"]}
        for d in data["devices"]
    ]


def render(root: Path | None = None, target: str = "ts") -> dict[str, str]:
    """Every generated file as ``{path relative to the output dir: text}``."""
    tgt = get_target(target)
    try:
        files = tgt.render(build_model(root))
    except _SPEC_FAULTS as e:
        raise SdkError(f"target {target!r}: {type(e).__name__}: {e}") from e
    for rel in files:
        if not any(rel.startswith(d.rstrip("/") + "/") for d in tgt.generated_dirs):
            raise SdkError(f"target {target!r} rendered {rel!r} outside its generated_dirs")
    return dict(sorted(files.items()))


def default_out(root: Path, target: str) -> Path:
    return (root / get_target(target).default_out).resolve()


def _extra(out: Path, tgt: Target, files: dict[str, str]) -> list[str]:
    found = []
    for d in tgt.generated_dirs:
        base = out / d
        if base.is_dir():
            for p in sorted(base.rglob("*")):
                if p.is_file() and p.relative_to(out).as_posix() not in files:
                    found.append(p.relative_to(out).as_posix())
    return found


def check(root: Path | None = None, target: str = "ts", out: Path | None = None) -> Report:
    """Compare the rendered files with ``out`` (default: the target's folder in the repo)."""
    root = (root or find_root()).resolve()
    out = (out or default_out(root, target)).resolve()
    tgt = get_target(target)
    files = render(root, target)
    report = Report()
    for rel, text in files.items():
        path = out / rel
        if not path.is_file():
            report.missing.append(rel)
        elif path.read_bytes() != text.encode("utf-8"):
            report.stale.append(rel)
    report.extra = _extra(out, tgt, files)
    return report


def generate(root: Path | None = None, target: str = "ts", out: Path | None = None) -> list[str]:
    """Write the files to ``out`` and delete extra files in the generated folders.

    Returns the paths (relative to ``out``) that were created, changed or deleted.
    """
    root = (root or find_root()).resolve()
    out = (out or default_out(root, target)).resolve()
    tgt = get_target(target)
    files = render(root, target)
    changed = []
    for rel, text in files.items():
        path = out / rel
        data = text.encode("utf-8")
        if not path.is_file() or path.read_bytes() != data:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            changed.append(rel)
    for rel in _extra(out, tgt, files):
        (out / rel).unlink()
        changed.append(rel)
    return changed
