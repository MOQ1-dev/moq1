#!/usr/bin/env python3
"""Check that every Manual translation was made from the current English file (stdlib only).

The Manual (github.com/MOQ1-dev/manual) keeps English at the root and one folder per language
under ``translations/`` (``pt-br/``, ``es/``, ``fr/``, ``zh-cn/``) with the same file names. Each
translation starts with one marker line that records the English file it was made from and that
file's hash::

    <!-- manual-i18n: source="README.md" sha256="<64 hex>" -->

The hash is the SHA-256 of the English file's bytes, with CRLF turned into LF first.

Commands::

    check.py check  MANUAL_DIR [--json]   exit 0 all fresh, 1 something to regenerate, 2 bad input
    check.py stamp  MANUAL_DIR translations/LANG/FILE...  write or refresh the marker line
    check.py hashes MANUAL_DIR [--json]   print the hash of every English file

``check`` fails when a required translation is missing, has no valid marker, names the wrong
source, records an old hash, or translates an English file that no longer exists. It ends with a
"regenerate:" list of the translation files to redo. Use ``stamp`` only after the translation
text really was redone from the current English file.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from dataclasses import asdict, dataclass
from pathlib import Path

ALL = "*"
TRANSLATIONS = "translations"  # every language folder lives here, below the Manual root
# language folder -> English files it must translate (ALL = every English .md at the root)
LANGUAGES: dict[str, str | tuple[str, ...]] = {
    "pt-br": ALL,
    "es": ALL,
    "fr": ALL,
    "zh-cn": ("5 - for factories.md",),
}
MARKER = re.compile(r'^<!--\s*manual-i18n:\s*source="([^"]+)"\s+sha256="([0-9a-f]{64})"\s*-->\s*$')


class InputError(Exception):
    """The given path is not a Manual checkout, or a stamp target is not a translation path."""


@dataclass(frozen=True)
class Problem:
    kind: str  # missing | unmarked | wrong-source | stale | orphan
    translation: str  # path relative to the Manual root, POSIX style
    source: str | None
    detail: str


def file_hash(path: Path) -> str:
    data = path.read_bytes().replace(b"\r\n", b"\n")
    return hashlib.sha256(data).hexdigest()


def marker_line(source: str, digest: str) -> str:
    return f'<!-- manual-i18n: source="{source}" sha256="{digest}" -->'


def read_marker(path: Path) -> tuple[str, str] | None:
    with path.open(encoding="utf-8", errors="replace") as fh:
        first = fh.readline().lstrip("\ufeff").rstrip("\r\n")
    m = MARKER.match(first)
    return (m.group(1), m.group(2)) if m else None


def english_files(root: Path) -> list[str]:
    if not root.is_dir() or not (root / "README.md").is_file():
        raise InputError(f"{root} is not a Manual checkout (no README.md at its root)")
    return sorted(p.name for p in root.glob("*.md") if p.is_file())


def required(lang: str, english: list[str]) -> list[str]:
    wanted = LANGUAGES[lang]
    return list(english) if wanted == ALL else [name for name in wanted if name in english]


def check(root: Path) -> list[Problem]:
    english = english_files(root)
    hashes = {name: file_hash(root / name) for name in english}
    problems: list[Problem] = []
    for lang in LANGUAGES:
        folder = root / TRANSLATIONS / lang
        needed = required(lang, english)
        for name in needed:
            rel = f"{TRANSLATIONS}/{lang}/{name}"
            path = folder / name
            if not path.is_file():
                problems.append(Problem("missing", rel, name, "no translation yet"))
                continue
            marker = read_marker(path)
            if marker is None:
                problems.append(Problem("unmarked", rel, name, "first line is not a valid marker"))
                continue
            source, digest = marker
            if source != name:
                problems.append(
                    Problem(
                        "wrong-source", rel, name, f'marker names "{source}", expected "{name}"'
                    )
                )
            elif digest != hashes[name]:
                problems.append(
                    Problem(
                        "stale",
                        rel,
                        name,
                        f"English changed: recorded {digest[:12]}, now {hashes[name][:12]}",
                    )
                )
        if folder.is_dir():
            for path in sorted(folder.glob("*.md")):
                if path.name not in needed:
                    problems.append(
                        Problem(
                            "orphan",
                            f"{TRANSLATIONS}/{lang}/{path.name}",
                            None,
                            "no English file of that name needs a translation here",
                        )
                    )
    return problems


def stamp(root: Path, targets: list[str]) -> list[str]:
    english = english_files(root)
    done = []
    for target in targets:
        parts = Path(target).parts
        if (
            len(parts) != 3
            or parts[0] != TRANSLATIONS
            or parts[1] not in LANGUAGES
            or parts[2] not in english
        ):
            raise InputError(
                f"{target}: expected {TRANSLATIONS}/LANG/FILE with LANG in {sorted(LANGUAGES)}"
            )
        path = root / target
        if not path.is_file():
            raise InputError(f"{target}: file does not exist")
        line = marker_line(parts[2], file_hash(root / parts[2]))
        lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
        if lines and MARKER.match(lines[0].lstrip("\ufeff").rstrip("\r\n")):
            lines[0] = line + "\n"
        else:
            lines.insert(0, line + "\n")
        path.write_text("".join(lines), encoding="utf-8")
        done.append(Path(target).as_posix())
    return done


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="cmd", required=True)
    p_check = sub.add_parser("check", help="fail when a translation is missing or stale")
    p_check.add_argument("manual", type=Path)
    p_check.add_argument("--json", action="store_true")
    p_stamp = sub.add_parser("stamp", help="write the marker line from the current English file")
    p_stamp.add_argument("manual", type=Path)
    p_stamp.add_argument("targets", nargs="+")
    p_hash = sub.add_parser("hashes", help="print the hash of every English file")
    p_hash.add_argument("manual", type=Path)
    p_hash.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    root = args.manual.expanduser().resolve()
    try:
        if args.cmd == "hashes":
            hashes = {name: file_hash(root / name) for name in english_files(root)}
            if args.json:
                print(json.dumps(hashes, indent=2, ensure_ascii=False))
            else:
                for name, digest in hashes.items():
                    print(f"{digest}  {name}")
            return 0
        if args.cmd == "stamp":
            for rel in stamp(root, args.targets):
                print(f"stamped {rel}")
            return 0
        problems = check(root)
    except InputError as e:
        print(f"manual i18n check: {e}", file=sys.stderr)
        return 2
    regenerate = sorted({p.translation for p in problems if p.kind != "orphan"})
    if args.json:
        out = {
            "ok": not problems,
            "problems": [asdict(p) for p in problems],
            "regenerate": regenerate,
            "remove": sorted(p.translation for p in problems if p.kind == "orphan"),
        }
        print(json.dumps(out, indent=2, ensure_ascii=False))
        return 1 if problems else 0
    for p in problems:
        print(f"{p.kind}: {p.translation}: {p.detail}")
    if problems:
        if regenerate:
            print("regenerate:")
            for rel in regenerate:
                print(f"  {rel}  (from {Path(rel).name})")
        orphans = [p.translation for p in problems if p.kind == "orphan"]
        if orphans:
            print("remove or rename:")
            for rel in orphans:
                print(f"  {rel}")
        print(f"manual translations: {len(problems)} problem(s)")
        return 1
    total = sum(len(required(lang, english_files(root))) for lang in LANGUAGES)
    print(f"manual translations: {total} checked, all match their English source")
    return 0


if __name__ == "__main__":
    sys.exit(main())
