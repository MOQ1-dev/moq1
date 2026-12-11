"""Generate, write and check the documentation derived from the specs.

``generate(root)`` returns ``{relative path: text}`` for every generated file. ``check`` compares
that with the files on disk; ``write`` brings the disk in line. Output is deterministic: no
timestamps, sorted indexes, LF line endings.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from moq1.docs.render import (
    GENERATED,
    cell,
    one_line,
    render_command,
    render_commands_index,
    render_protocol_md,
    render_protocol_txt,
)
from moq1.spec import SpecError, find_root, list_devices, load_spec

START = "<!-- generated:start -->"
END = "<!-- generated:end -->"
LLMS = "llms.txt"
CATALOG = "CATALOG.md"
README = "README.md"
README_START = "<!-- devices:start -->"
README_END = "<!-- devices:end -->"


class DocsError(Exception):
    """Docs cannot be generated (for example llms.txt has no generated block)."""


@dataclass
class Report:
    """Differences between generated text and the files on disk."""

    stale: list[str] = field(default_factory=list)
    missing: list[str] = field(default_factory=list)
    extra: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not (self.stale or self.missing or self.extra)


def _devices(root: Path) -> list[tuple[Path, dict[str, Any]]]:
    out = []
    for path in list_devices(root):
        spec = load_spec(path, root)
        out.append((path, spec))
    out.sort(key=lambda ps: (ps[1]["category"], ps[1]["id"]))
    return out


def _llms_block(root: Path, devices: list[tuple[Path, dict[str, Any]]]) -> str:
    lines = []
    for path, spec in devices:
        rel = path.parent.relative_to(root).as_posix()
        lines.append(f"- [{spec['id']}]({rel}/README.md) ({spec['category']}, {spec['platform']})")
        lines.append(f"  - [protocol.md]({rel}/protocol.md): full protocol, human readable")
        lines.append(f"  - [protocol.txt]({rel}/protocol.txt): dense plain text for agents")
        for name, what in (
            ("SOURCES.md", "where each fact came from"),
            ("hardware.md", "hardware"),
        ):
            if (path.parent / name).is_file():
                lines.append(f"  - [{name}]({rel}/{name}): {what}")
        names = sorted(c["name"] for c in spec["commands"] + spec["notifications"])
        links = ", ".join(f"[{n}]({rel}/commands/{n}.md)" for n in names)
        lines.append(f"  - commands: {links}")
    return "\n".join(lines)


def _llms_text(root: Path, devices: list[tuple[Path, dict[str, Any]]]) -> str | None:
    path = root / LLMS
    if not path.is_file():
        return None
    text = path.read_text(encoding="utf-8")
    if text.count(START) != 1 or text.count(END) != 1 or text.index(START) > text.index(END):
        raise DocsError(
            f"{LLMS} must contain exactly one {START} ... {END} block (under '## Devices')"
        )
    head, rest = text.split(START, 1)
    _, tail = rest.split(END, 1)
    body = _llms_block(root, devices)
    return f"{head}{START}\n{body}\n{END}{tail}"


def _readme_devices_block(root: Path, devices: list[tuple[Path, dict[str, Any]]]) -> str:
    lines = ["| device | category | status |", "|---|---|---|"]
    for path, spec in devices:
        rel = path.parent.relative_to(root).as_posix()
        lines.append(
            f"| [{spec['id']}]({rel}/) | {spec['category']} | {cell(spec.get('status', '-'))} |"
        )
    return "\n".join(lines)


def _readme_text(root: Path, devices: list[tuple[Path, dict[str, Any]]]) -> str | None:
    """README.md with its devices block regenerated; None when there is no README or no block."""
    path = root / README
    if not path.is_file():
        return None
    text = path.read_text(encoding="utf-8")
    if README_START not in text and README_END not in text:
        return None
    if (
        text.count(README_START) != 1
        or text.count(README_END) != 1
        or text.index(README_START) > text.index(README_END)
    ):
        raise DocsError(f"{README} must contain exactly one {README_START} ... {README_END} block")
    head, rest = text.split(README_START, 1)
    _, tail = rest.split(README_END, 1)
    return f"{head}{README_START}\n{_readme_devices_block(root, devices)}\n{README_END}{tail}"


def _verified_count(spec: dict[str, Any]) -> int:
    """Number of protocol objects whose confidence is `verified` (the advertisement, seen on a
    real unit, proves nothing about the bytes it answers, so it is not counted)."""
    n = 0
    stack: list[Any] = [{k: v for k, v in spec.items() if k != "advertising"}]
    while stack:
        obj = stack.pop()
        if isinstance(obj, dict):
            n += obj.get("confidence") == "verified"
            stack.extend(obj.values())
        elif isinstance(obj, list):
            stack.extend(obj)
    return n


def _catalog(devices: list[tuple[Path, dict[str, Any]]], root: Path) -> str:
    lines = [
        f"<!-- {GENERATED} from devices/*/*/device.yaml. do not edit. -->",
        "# catalog",
        "",
        f"> {GENERATED} from the device metadata. do not edit.",
        "",
        "twin: always yes, because the twin is driven by the spec, so any device with a spec runs "
        "in it. verified: number of spec items (commands, fields, GATT entries and so on) marked "
        "`verified`, meaning proven on a real unit.",
        "",
        "| device | category | platform | sensors | capabilities | twin | verified | status |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for path, spec in devices:
        rel = path.parent.relative_to(root).as_posix()
        parts = ", ".join(s["part"] for s in spec.get("sensors", []) if s.get("part")) or "-"
        features = ", ".join(spec.get("features", [])) or "-"
        # Every status in the schema (twin-only, verified, orderable) implies a working twin.
        twin = "yes"
        verified = _verified_count(spec)
        lines.append(
            f"| [{spec['id']}]({rel}/README.md) | {spec['category']} | {spec['platform']} "
            f"| {cell(parts)} | {cell(features)} | {twin} "
            f"| {f'{verified} items' if verified else 'none yet'} | {spec.get('status', '-')} |"
        )
    return "\n".join(lines) + "\n"


def generate(root: Path | None = None) -> dict[str, str]:
    """Every generated file as ``{path relative to root (posix): text}``."""
    root = (root or find_root()).resolve()
    devices = _devices(root)
    files: dict[str, str] = {}
    for path, spec in devices:
        rel = path.parent.relative_to(root).as_posix()
        dev, plat = spec["id"], spec["platform"]
        files[f"{rel}/protocol.md"] = render_protocol_md(spec, plat, dev)
        files[f"{rel}/protocol.txt"] = render_protocol_txt(spec, plat, dev)
        files[f"{rel}/commands/README.md"] = render_commands_index(spec, plat, dev)
        for cmd in spec["commands"] + spec["notifications"]:
            files[f"{rel}/commands/{cmd['name']}.md"] = render_command(spec, cmd, plat, dev)
    llms = _llms_text(root, devices)
    if llms is not None:
        files[LLMS] = llms
    readme = _readme_text(root, devices)
    if readme is not None:
        files[README] = readme
    files[CATALOG] = _catalog(devices, root)
    return dict(sorted(files.items()))


def _extra(root: Path, files: dict[str, str]) -> list[str]:
    out = []
    for path in list_devices(root):
        cdir = path.parent / "commands"
        if cdir.is_dir():
            for md in sorted(cdir.glob("*.md")):
                rel = md.relative_to(root).as_posix()
                if rel not in files:
                    out.append(rel)
    return out


def check(root: Path | None = None) -> Report:
    root = (root or find_root()).resolve()
    files = generate(root)
    report = Report()
    for rel, text in files.items():
        target = root / rel
        if not target.is_file():
            report.missing.append(rel)
        elif target.read_bytes() != text.encode("utf-8"):
            report.stale.append(rel)
    report.extra = _extra(root, files)
    return report


def write(root: Path | None = None) -> list[str]:
    """Write every generated file (and delete stale command pages); return paths changed."""
    root = (root or find_root()).resolve()
    files = generate(root)
    changed = []
    for rel, text in files.items():
        target = root / rel
        data = text.encode("utf-8")
        if not target.is_file() or target.read_bytes() != data:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(data)
            changed.append(rel)
    for rel in _extra(root, files):
        (root / rel).unlink()
        changed.append(rel)
    return changed


__all__ = ["DocsError", "Report", "SpecError", "check", "generate", "one_line", "write"]
