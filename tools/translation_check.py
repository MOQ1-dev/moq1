#!/usr/bin/env python3
"""Warn when a translation is older than its English source (standard library only).

A translation records its source in its first line::

    <!-- translation-of: README.md @ <full commit sha> -->

For each such file this tool asks git whether the source changed after that commit
(``git log --format=%H <sha>..HEAD -- <source>``). A stale translation prints a GitHub Actions
``::warning file=...::`` line. So does a file that should be a translation but has no valid
marker: ``README.<x>.md`` at the root or in ``devices/*/*/``, and ``docs/<lang>/*.md`` for
pt-BR, es and fr. A recorded sha that is missing or not an ancestor of HEAD (rebased history)
also warns ("re-record it") and no stale count is computed for it. Exit codes: 0 fine, or stale,
unknown sha or unmarked (warning only), 1 the same with ``--strict``, 2 a missing source file,
a root that is not a git repository, or git failing.

    python3 tools/translation_check.py [--strict] [--root DIR]
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

MARKER = re.compile(r"^<!--\s*translation-of:\s*(\S+)\s*@\s*([0-9a-fA-F]{7,64})\s*-->\s*$")
SKIP_DIRS = {".git", ".venv", "node_modules", ".claude", "__pycache__", "captures"}
TEXT_SUFFIXES = {".md", ".txt", ".html", ".yaml", ".yml"}
LANGS = ("pt-BR", "es", "fr")  # language folders under docs/


class CheckError(Exception):
    """A real error: missing source file, root not a git repository, or git failing."""


def find_translations(root: Path) -> list[tuple[Path, str, str]]:
    """``(file, source path, sha)`` for every file whose first line is the marker."""
    found = []
    for path in sorted(root.rglob("*")):
        rel = path.relative_to(root)
        if any(part in SKIP_DIRS for part in rel.parts):
            continue
        if not path.is_file() or path.suffix not in TEXT_SUFFIXES:
            continue
        with path.open(encoding="utf-8", errors="ignore") as fh:
            first = fh.readline()
        m = MARKER.match(first.rstrip("\n"))
        if m:
            found.append((path, m.group(1), m.group(2)))
    return found


def expected_translations(root: Path) -> list[Path]:
    """Files that look like translations: ``README.<x>.md`` at the root or in a device folder,
    and ``docs/<lang>/*.md`` for the known languages."""
    out = set(root.glob("README.*.md"))
    out |= set(root.glob("devices/*/*/README.*.md"))
    for lang in LANGS:
        out |= set((root / "docs" / lang).glob("*.md"))
    return sorted(p for p in out if p.is_file())


def find_unmarked(root: Path) -> list[Path]:
    """Expected translations whose first line is not a valid marker."""
    marked = {p for p, _, _ in find_translations(root)}
    return [p for p in expected_translations(root) if p not in marked]


def _git(root: Path, *args: str) -> subprocess.CompletedProcess[str]:
    try:
        return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True, check=False)
    except OSError as e:
        raise CheckError(f"git could not be run: {e}") from e


def changed_since(root: Path, sha: str, source: str) -> list[str]:
    """Commits after ``sha`` that touched ``source`` (newest first)."""
    done = _git(root, "log", "--format=%H", f"{sha}..HEAD", "--", source)
    if done.returncode != 0:
        raise CheckError(f"git failed (log) for {source} since {sha}: {done.stderr.strip()}")
    return done.stdout.split()


def is_ancestor(root: Path, sha: str) -> bool:
    """True when ``sha`` is a commit in HEAD's history. False when missing or not an ancestor."""
    if _git(root, "cat-file", "-e", f"{sha}^{{commit}}").returncode != 0:
        return False
    done = _git(root, "merge-base", "--is-ancestor", sha, "HEAD")
    if done.returncode == 0:
        return True
    if done.returncode == 1:
        return False
    raise CheckError(f"git failed (merge-base) for {sha}: {done.stderr.strip()}")


def check(
    root: Path,
) -> tuple[list[tuple[Path, str, str, list[str]]], list[tuple[Path, str, str]], int]:
    """Return ``(stale entries, entries whose recorded commit is not in this history, checked)``.

    Raise CheckError for a root that is not a git repository, a missing source file, or git
    failing.
    """
    if _git(root, "rev-parse", "--git-dir").returncode != 0:
        raise CheckError(f"{root} is not a git repository")
    translations = find_translations(root)
    stale = []
    unknown = []
    for path, source, sha in translations:
        rel = path.relative_to(root).as_posix()
        if not (root / source).is_file():
            raise CheckError(f"{rel}: source file {source} does not exist")
        if not is_ancestor(root, sha):
            unknown.append((path, source, sha))
            continue
        newer = changed_since(root, sha, source)
        if newer:
            stale.append((path, source, sha, newer))
    return stale, unknown, len(translations)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--strict", action="store_true", help="exit 1 when a translation is stale")
    parser.add_argument(
        "--root", type=Path, default=Path(__file__).resolve().parent.parent, help="repository root"
    )
    args = parser.parse_args(argv)
    root = args.root.resolve()
    try:
        stale, unknown, total = check(root)
    except CheckError as e:
        print(f"translation check FAILED: {e}", file=sys.stderr)
        return 2
    unmarked = find_unmarked(root)
    for path, source, sha in unknown:
        rel = path.relative_to(root).as_posix()
        print(
            f"::warning file={rel}::Recorded commit {sha[:12]} is not in this branch's history; "
            f"re-record it (set the sha in the first line to a commit of {source} you "
            "translated from)."
        )
    for path in unmarked:
        rel = path.relative_to(root).as_posix()
        print(
            f"::warning file={rel}::Translation has no valid first-line marker "
            "(<!-- translation-of: SOURCE @ FULL_SHA -->), so its freshness cannot be checked."
        )
    for path, source, sha, newer in stale:
        rel = path.relative_to(root).as_posix()
        print(
            f"::warning file={rel}::Translation is out of date: {source} changed "
            f"{len(newer)} time(s) after {sha[:12]} (latest {newer[0][:12]}). "
            "Update the translation, then set the sha in its first line."
        )
    print(
        f"{total} translation(s) checked, {len(stale)} stale, "
        f"{len(unknown)} with an unknown recorded commit, {len(unmarked)} without a marker"
    )
    return 1 if (stale or unknown or unmarked) and args.strict else 0


if __name__ == "__main__":
    sys.exit(main())
