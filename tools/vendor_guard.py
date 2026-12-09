#!/usr/bin/env python3
"""Vendor-file guard: keep vendor material and payment documents out of git.

Runs as a git pre-commit hook (``--staged``) and in CI (``--all`` and ``--range``).
Standard library only, so the hook works before any virtualenv exists.

A file is rejected when:
  1. any path component ends in a blocked extension (BLOCKED_EXTENSIONS: PDFs,
     frameworks, Android/iOS packages and libraries, archives, CAD files, office
     documents, camera photos); ``.framework`` is usually a directory, hence "component";
     a component named like a vault or vendor checkout ("vault", or ending in "-vault" or
     "-vendor") is blocked too;
  2. the path contains a word from the optional local word list (``publish/guard-words.txt``,
     one word per line, any case): names of local vendor folders. The list is not part of every
     checkout; without it this rule is off;
  3. its content matches a payment-document marker (see CONTENT_MARKERS);
  4. its content starts like a PDF, zip/aar, Mach-O binary or Git LFS pointer, whatever its name.

The markers are regexes on purpose: the pattern text (e.g. ``\\s+``) never matches
itself, so this file and its tests pass the guard without any allowlist. There
is deliberately no allowlist or bypass flag. ``git commit --no-verify`` skips
the local hook, but CI runs the same checks over every commit in a PR or push.

Usage:
  vendor_guard.py --staged            # files staged for commit (index content)
  vendor_guard.py --all               # every tracked file in the working tree
  vendor_guard.py --range BASE..HEAD  # every file added/changed in each commit
  vendor_guard.py PATH [PATH ...]     # explicit files on disk
"""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
from collections.abc import Callable, Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path, PurePosixPath

BLOCKED_EXTENSIONS: tuple[str, ...] = (
    # original list
    ".pdf", ".framework", ".aar", ".bin", ".zip", ".xcuserstate",
    # CAD and 3D exchange files
    ".step", ".stp", ".stl", ".iges", ".igs", ".3mf", ".f3d",
    # archives
    ".7z", ".rar", ".tar.gz", ".tgz",
    # app packages and compiled libraries
    ".ipa", ".apk", ".xcframework", ".so", ".a", ".dylib", ".jar", ".dex",
    # office documents
    ".docx", ".xlsx", ".pptx", ".doc", ".xls", ".ppt",
    # factory photos (our own images are webp, svg or png)
    ".jpg", ".jpeg",
)  # fmt: skip
GUARD_WORDS_FILE = Path(__file__).resolve().parent.parent / "publish" / "guard-words.txt"


def _load_guard_words(path: Path = GUARD_WORDS_FILE) -> tuple[str, ...]:
    """Words that block a path, from the optional local list ("#" starts a comment)."""
    try:
        lines = path.read_text(encoding="utf-8").splitlines()
    except (OSError, UnicodeDecodeError):
        return ()
    return tuple(w.strip().lower() for w in lines if w.strip() and not w.lstrip().startswith("#"))


BLOCKED_PATH_WORDS: tuple[str, ...] = _load_guard_words()
# Folder names that mark a private vault or vendor checkout (matched as a whole path component).
BLOCKED_PATH_COMPONENTS: tuple[str, ...] = ("vault",)
BLOCKED_PATH_SUFFIXES: tuple[str, ...] = ("-vault", "-vendor")

# Payment / invoice markers, matched on decoded text (UTF-8, plus UTF-16 when the
# blob has NUL bytes) so a no-break space or a UTF-16 text export cannot slip by.
# Kept narrow to avoid false positives on our own docs: prose about writing code
# in the Swift language, even "...the Swift code:" before a code block,
# is allowed. Bank-form labels are not: the all-caps network name with code or
# BIC (either order), or any case followed by a colon and a BIC-shaped value. Labels are neutral
# slugs and no marker is ever spelled literally here: the guard scans itself.
_BIC = r"[A-Z]{6}[A-Z0-9]{2}(?:[A-Z0-9]{3})?\b"
CONTENT_MARKERS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("bank-swift-field", re.compile(r"\bSWIFT\s*(?:(?i:code)|/?\s*BIC)\b")),
    ("bank-swift-field", re.compile(r"\bBIC\s*/\s*SWIFT\b")),
    ("bank-swift-field", re.compile(r"(?i:\bswift(?:\s*code)?)\s*[:：]\s*" + _BIC)),
    ("bank-account-id-field", re.compile(r"\bIBAN\b")),
    ("bank-account-field", re.compile(r"(?i)\bbank\s+account\s*(?:no\b|number\b|#|[:：])")),
    ("bank-payee-field", re.compile(r"(?i)\bbeneficiary\b")),
    ("invoice-proforma", re.compile(r"(?i)\bpro[\s-]?forma\s+invoice\b")),
)

# Content that is a vendor-style binary whatever its filename says (catches a
# renamed manual.pdf -> manual.txt). Checked at the start of the blob.
MAGIC_PREFIXES: tuple[tuple[str, tuple[bytes, ...]], ...] = (
    ("pdf-content", (b"%PDF-",)),
    ("git-lfs-pointer", (b"version https://git-lfs.github.com/spec/v1",)),
    ("zip-content", (b"PK\x03\x04", b"PK\x05\x06")),  # zip, aar, jar, docx
    (
        "mach-o-binary",
        (
            b"\xfe\xed\xfa\xce",
            b"\xfe\xed\xfa\xcf",
            b"\xce\xfa\xed\xfe",
            b"\xcf\xfa\xed\xfe",
            b"\xca\xfe\xba\xbe",
        ),
    ),  # fmt: skip
)


def _texts(data: bytes) -> Iterator[str]:
    yield data.decode("utf-8", "replace")
    if b"\x00" in data:
        yield data.decode("utf-16-le", "ignore")
        yield data.decode("utf-16-be", "ignore")


@dataclass(frozen=True)
class Violation:
    path: str
    reason: str
    where: str = ""  # commit sha in --range mode

    def __str__(self) -> str:
        prefix = f"{self.where[:10]}:" if self.where else ""
        return f"  {prefix}{self.path}: {self.reason}"


def check_path(path: str) -> list[str]:
    """Return reasons the path itself is forbidden (empty list if fine)."""
    reasons = []
    parts = [p.lower() for p in PurePosixPath(path.replace("\\", "/")).parts]
    for part in parts:
        for ext in BLOCKED_EXTENSIONS:
            if part.endswith(ext):
                reasons.append(f"blocked extension {ext}")
    for part in parts:
        if part in BLOCKED_PATH_COMPONENTS or part.endswith(BLOCKED_PATH_SUFFIXES):
            reasons.append(f'path component "{part}"')
    for word in BLOCKED_PATH_WORDS:
        if word in path.lower():
            reasons.append(f'path contains "{word}"')
    return sorted(set(reasons))


def check_content(data: bytes) -> list[str]:
    """Return reasons the content is forbidden (empty list if fine)."""
    reasons = {label for label, prefixes in MAGIC_PREFIXES if data.startswith(prefixes)}
    if b"%PDF-" in data[:1024]:  # the PDF spec allows junk before the header
        reasons.add("pdf-content")
    for text in _texts(data):
        reasons.update(label for label, pattern in CONTENT_MARKERS if pattern.search(text))
    return sorted(reasons)


def check_file(path: str, read: Callable[[], bytes | None], where: str = "") -> list[Violation]:
    reasons = check_path(path)
    data = read()
    if data is not None:
        reasons += check_content(data)
    return [Violation(path, r, where) for r in reasons]


# --- git plumbing -------------------------------------------------------------


def _git(*args: str) -> bytes:
    return subprocess.run(["git", *args], capture_output=True, check=True).stdout


def _git_paths(*args: str) -> list[str]:
    return [p for p in _git(*args).decode("utf-8", "surrogateescape").split("\0") if p]


def _git_blob(spec: str) -> bytes | None:
    try:
        return _git("cat-file", "blob", spec)
    except subprocess.CalledProcessError:
        return None  # submodule, or not a blob


def _read_disk(path: str) -> bytes | None:
    p = Path(path)
    if p.is_symlink():
        return os.readlink(p).encode("utf-8", "surrogateescape")  # git stores the target
    if not p.is_file():
        return None
    return p.read_bytes()


def scan_staged() -> list[Violation]:
    paths = _git_paths("diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR")
    return [v for p in paths for v in check_file(p, lambda p=p: _git_blob(f":{p}"))]


def scan_all() -> list[Violation]:
    paths = _git_paths("ls-files", "-z")
    return [v for p in paths for v in check_file(p, lambda p=p: _read_disk(p))]


def scan_range(rev_range: str) -> list[Violation]:
    """Check every file added or modified in every commit of the range.

    Catches a file that was committed and later deleted: it is still in history.
    """
    violations = []
    for sha in _git("rev-list", "--reverse", rev_range).decode().split():
        paths = _git_paths(
            "diff-tree", "--root", "--no-commit-id", "-r", "-z", "--name-only",
            "--diff-filter=ACMR", "-m", sha,
        )  # fmt: skip
        for p in dict.fromkeys(paths):
            violations += check_file(p, lambda p=p, sha=sha: _git_blob(f"{sha}:{p}"), where=sha)
    return violations


def scan_paths(paths: Iterable[str]) -> list[Violation]:
    return [v for p in paths for v in check_file(p, lambda p=p: _read_disk(p))]


# --- CLI ----------------------------------------------------------------------


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--staged", action="store_true", help="check files staged for commit")
    parser.add_argument("--all", action="store_true", help="check every tracked file")
    parser.add_argument("--range", metavar="BASE..HEAD", help="check every commit in a range")
    parser.add_argument("paths", nargs="*", help="check these files on disk")
    args = parser.parse_args(argv)
    if sum([args.staged, args.all, bool(args.range), bool(args.paths)]) != 1:
        parser.error("give exactly one of --staged, --all, --range or PATH ...")

    if args.staged:
        violations, scope = scan_staged(), "staged files"
    elif args.all:
        violations, scope = scan_all(), "tracked files"
    elif args.range:
        violations, scope = scan_range(args.range), f"commits {args.range}"
    else:
        violations, scope = scan_paths(args.paths), "given files"

    if not violations:
        print(f"vendor-guard: OK ({scope})")
        return 0

    print(f"vendor-guard: BLOCKED, {len(violations)} problem(s) in {scope}:", file=sys.stderr)
    for v in violations:
        print(v, file=sys.stderr)
    print(
        "\nVendor material (SDKs, binaries, vendor PDFs) and payment documents must never"
        "\nbe committed. Unstage with: git restore --staged <path>"
        "\nIf it is already in a commit, rewrite that commit before pushing.",
        file=sys.stderr,
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
