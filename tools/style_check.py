#!/usr/bin/env python3
"""Report public prose that is not lowercase. It reports; it never rewrites.

The project's writing rule: all prose is lowercase, in every language, including names of
places, companies and products. Capitals stay only for MOQ1, the tagline "MOQ: 1.",
MOQ1.dev, acronyms and abbreviations, plus units, standard symbols and anything typed
exactly (code, commands, file names, field names, ids, urls, env vars, quoted error
messages, key names).

Usage: uv run python tools/style_check.py [--root DIR] [--json] [--allow FILE] [paths...]
Exit codes: 0 clean, 1 findings, 2 usage error.

With no paths the script walks --root (default: the repo root) using the include and
exclude lists below. It walks the filesystem, so it also works in an exported tree.
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import os
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_ROOT = HERE.parent
DEFAULT_ALLOW = HERE / "style_allow.txt"

# Source files that hold UI strings as `key: "value"` entries; only the values are checked.
STRING_TABLE_FILES = {
    "site/site.js",
    "apps/playground/src/i18n.ts",
}

# Directory names skipped at any depth.
EXCLUDE_DIR_NAMES = {
    ".git",
    ".vite",
    ".pytest_cache",
    ".ruff_cache",
    ".mypy_cache",
    "node_modules",
    ".venv",
    "dist",
    "build",
    "test-results",
    "playwright-report",
    "internal",
}
# Directory paths (relative to the root) skipped.
EXCLUDE_DIR_PATHS = {
    "_manual",
    ".claude",
    "captures",
    "publish",
    "agents",
    "site/app",
    "site/playground",
    "sdk/ts/src/generated",
    "tests/fixtures",
    "twin/ts/test/vectors",
}
EXCLUDE_FILE_PATHS = {
    "apps/whitelabel-web/PRIVACY_POLICY_TEMPLATE.md",
    "apps/whitelabel-web/public/privacy-policy.html",
    "CATALOG.md",
}
# Root-level markdown files that are checked (fnmatch patterns). Any other .md file at the
# root is not public prose and is skipped. CLAUDE.md is a symlink to AGENTS.md.
ROOT_MD_PUBLIC = ("README*.md", "AGENTS.md", "SECURITY.md", "ORDERING.md")
EXCLUDE_FILE_PREFIXES = ("LICENSE", "NOTICE")  # basename prefixes, any depth

PUNCT = "*_~\"'“”‘’«»()[]{}.,;:!?…¿¡"
HINT_PUNCT = "*_~\"'“”‘’«»().,;:!?…"  # PUNCT without brackets
TYPED_MARKERS = set("/\\_=@#${}<>+|")
TYPED_DOT = re.compile(r"\w[.:]\w")
HEX = re.compile(r"^0[xX][0-9A-Fa-f]+$")
KEY_HINT = re.compile(r"^\[[A-Z]+\]$")
# a single capital after one of these is a key name (Ctrl-C, Cmd-K), not a word
KEY_PREFIXES = {"Ctrl", "Cmd"}
PIECE_SPLIT = re.compile(r"[-'’–—]")


# ---------------------------------------------------------------------------
# file selection


def _is_generated_doc(parts: tuple[str, ...]) -> bool:
    if len(parts) == 4 and parts[0] == "devices" and parts[3] in ("protocol.md", "protocol.txt"):
        return True
    return (
        len(parts) == 5
        and parts[0] == "devices"
        and parts[3] == "commands"
        and parts[4].endswith(".md")
    )


def classify(rel: str) -> str | None:
    """Return the file kind ('md', 'html', 'table') or None if not checked."""
    parts = tuple(rel.split("/"))
    name = parts[-1]
    if (
        name.startswith(EXCLUDE_FILE_PREFIXES)
        or rel in EXCLUDE_FILE_PATHS
        or _is_generated_doc(parts)
    ):
        return None
    for d in parts[:-1]:
        if d in EXCLUDE_DIR_NAMES:
            return None
    for p in EXCLUDE_DIR_PATHS:
        if rel.startswith(p + "/"):
            return None
    if rel in STRING_TABLE_FILES:
        return "table"
    if len(parts) == 1 and name.endswith(".md"):
        return "md" if any(fnmatch.fnmatchcase(name, pat) for pat in ROOT_MD_PUBLIC) else None
    if name.endswith(".md") or name == "llms.txt":
        return "md"
    if name.endswith(".html"):
        if parts[0] == "site" and len(parts) > 1:
            return "html"
        if len(parts) == 3 and parts[0] in ("apps", "examples") and name == "index.html":
            return "html"
        if rel == "twin/panel/index.html":
            return "html"
        return None
    if name.endswith(".json") and len(parts) == 4 and parts[:3] == ("apps", "shared", "strings"):
        return "table"
    if (
        name.endswith(".json")
        and len(parts) == 5
        and parts[:4] == ("apps", "shared", "widgets", "strings")
    ):
        return "table"
    return None


def walk(root: Path):
    for dirpath, dirnames, filenames in os.walk(root):
        rel_dir = Path(dirpath).relative_to(root).as_posix()
        rel_dir = "" if rel_dir == "." else rel_dir
        keep = []
        for d in sorted(dirnames):
            rel = f"{rel_dir}/{d}" if rel_dir else d
            if d in EXCLUDE_DIR_NAMES or rel in EXCLUDE_DIR_PATHS:
                continue
            keep.append(d)
        dirnames[:] = keep
        for f in sorted(filenames):
            yield Path(dirpath) / f


def select_files(root: Path, paths: list[str]) -> list[tuple[Path, str, str]]:
    candidates: list[Path] = []
    if not paths:
        candidates = list(walk(root))
    else:
        for p in paths:
            pp = Path(p)
            if not pp.is_absolute():
                pp = Path.cwd() / pp
            if pp.is_dir():
                candidates.extend(walk(pp))
            elif pp.is_file():
                candidates.append(pp)
    out = []
    seen = set()
    for c in candidates:
        try:
            rel = c.resolve().relative_to(root.resolve()).as_posix()
        except ValueError:
            rel = c.name
        kind = classify(rel)
        if kind and rel not in seen:
            seen.add(rel)
            out.append((c, rel, kind))
    out.sort(key=lambda t: t[1])
    return out


# ---------------------------------------------------------------------------
# allow file


def load_allow(path: Path) -> tuple[set[str], list[str]]:
    words: set[str] = set()
    phrases: list[str] = []
    if not path.is_file():
        return words, phrases
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        if " " in line:
            phrases.append(line)
        else:
            words.add(line)
    phrases.sort(key=len, reverse=True)
    return words, phrases


# ---------------------------------------------------------------------------
# tokenising


def _blank(m: re.Match[str]) -> str:
    return re.sub(r"[^\n]", " ", m.group(0))


def _is_acronym(piece: str) -> bool:
    # `&` and parentheses are allowed inside: Q&A, R&D, 6D(4)
    piece = re.sub(r"[()&]", "", piece)
    return len(piece) >= 2 and all(c.isupper() or c.isdigit() for c in piece)


def piece_ok(piece: str, allow: set[str]) -> bool:
    if not any(c.isupper() for c in piece):
        return True
    if piece in allow:
        return True
    if _is_acronym(piece):
        return True
    return piece.endswith("s") and _is_acronym(piece[:-1])


def check_text(text: str, allow: set[str], phrases: list[str], orig: str | None = None):
    """Yield (line, col, word, context); line and col are 1-based within `text`.

    `orig` is the unmasked text with the same line structure, used only for the context.
    """
    for ph in phrases:
        text = text.replace(ph, " " * len(ph))
    orig_lines = (orig if orig is not None else text).split("\n")
    for lineno, line in enumerate(text.split("\n"), 1):
        shown = orig_lines[lineno - 1] if lineno <= len(orig_lines) else line
        for m in re.finditer(r"\S+", line):
            chunk = m.group(0)
            # key hints like [P] and placeholders like {name} are typed text
            if KEY_HINT.match(chunk.strip(HINT_PUNCT)) or "{" in chunk or "}" in chunk:
                continue
            start = m.start()
            core = chunk.lstrip(PUNCT)
            start += len(chunk) - len(core)
            core = core.rstrip(PUNCT)
            if not core:
                continue
            if TYPED_MARKERS & set(core) or TYPED_DOT.search(core) or HEX.match(core):
                continue
            offset = 0
            prev = ""
            for piece in PIECE_SPLIT.split(core):
                is_key = len(piece) == 1 and prev in KEY_PREFIXES
                if piece and not is_key and not piece_ok(piece, allow):
                    col = start + offset
                    lo = max(0, col - 25)
                    ctx = shown[lo : col + len(piece) + 25].strip()
                    yield lineno, col + 1, piece, ctx
                offset += len(piece) + 1
                prev = piece


# ---------------------------------------------------------------------------
# markdown


def strip_markdown(text: str) -> str:
    lines = text.split("\n")
    # front matter
    if lines and lines[0].strip() == "---":
        for i in range(1, len(lines)):
            if lines[i].strip() in ("---", "..."):
                for j in range(i + 1):
                    lines[j] = ""
                break
    # fenced code blocks
    fence: tuple[str, int] | None = None
    for i, line in enumerate(lines):
        m = re.match(r"^\s{0,3}(`{3,}|~{3,})", line)
        if fence is None:
            if m:
                fence = (m.group(1)[0], len(m.group(1)))
                lines[i] = ""
        else:
            lines[i] = ""
            closes = m and m.group(1)[0] == fence[0] and len(m.group(1)) >= fence[1]
            if closes and line.strip().strip(fence[0]) == "":
                fence = None
    text = "\n".join(lines)
    text = re.sub(r"<!--.*?-->", _blank, text, flags=re.S)
    text = re.sub(r"<(code|pre|kbd)\b[^>]*>.*?</\1\s*>", _blank, text, flags=re.S | re.I)
    text = re.sub(r"(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)", _blank, text, flags=re.S)
    text = re.sub(r"(?m)^ {0,3}\[[^\]\n]+\]:[ \t]*\S.*$", _blank, text)
    text = re.sub(
        r"\]\((?:[^()\n]|\([^()\n]*\))*\)", lambda m: "]" + " " * (len(m.group(0)) - 1), text
    )
    text = re.sub(r"\]\[[^\]\n]*\]", lambda m: "]" + " " * (len(m.group(0)) - 1), text)
    text = re.sub(r"</?[A-Za-z][^<>]*>", _blank, text)
    text = re.sub(r"<!\w[^>]*>", _blank, text)
    text = re.sub(r"\b[A-Za-z][A-Za-z0-9+.-]*://\S+", _blank, text)
    text = re.sub(r"\bwww\.\S+", _blank, text)
    return text


# ---------------------------------------------------------------------------
# html


ATTRS = {"alt", "title", "aria-label", "placeholder"}
SKIP_TAGS = {"script", "style", "code", "pre", "kbd"}
META_KEYS = ("description", "og:title", "og:description")


class _Html(HTMLParser):
    def __init__(self, allow: set[str], phrases: list[str]):
        super().__init__(convert_charrefs=False)
        self.allow = allow
        self.phrases = phrases
        self.skip = 0
        self.found: list[tuple[int, int, str, str]] = []

    def _add(self, text: str, line0: int, col0: int):
        for ln, col, word, ctx in check_text(text, self.allow, self.phrases):
            self.found.append((line0 + ln - 1, col if ln > 1 else col0 + col, word, ctx))

    def handle_starttag(self, tag, attrs):
        if tag in SKIP_TAGS:
            self.skip += 1
        line, col = self.getpos()
        raw = self.get_starttag_text() or ""
        d = {k: (v or "") for k, v in attrs}
        names = set(ATTRS)
        if tag == "meta":
            key = (d.get("name") or d.get("property") or "").lower()
            if key in META_KEYS or key.startswith("twitter:"):
                names.add("content")
        for k, v in attrs:
            if k in names and v:
                idx = raw.find(v)
                extra = raw[: max(idx, 0)].count("\n")
                self._add(v, line + extra, col if not extra else 0)

    def handle_startendtag(self, tag, attrs):
        # self-closing tags never open a skip region
        was = self.skip
        self.handle_starttag(tag, attrs)
        self.skip = was

    def handle_endtag(self, tag):
        if tag in SKIP_TAGS and self.skip:
            self.skip -= 1

    def handle_data(self, data):
        if self.skip:
            return
        line, col = self.getpos()
        self._add(data, line, col)


def check_html(text: str, allow: set[str], phrases: list[str]):
    p = _Html(allow, phrases)
    p.feed(text)
    p.close()
    return p.found


# ---------------------------------------------------------------------------
# string tables (json strings files, js/ts i18n sources)

_KEY = r"""(?:^|[{,\[])\s*["']?[A-Za-z_$][\w.$-]*["']?\s*:\s*"""
_VALUE = r"""("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`[^`$\\]*`)"""
TABLE_RE = re.compile(_KEY + _VALUE, re.M)


def table_mask(text: str) -> str:
    """Blank everything except the content of `key: "value"` literals."""
    text = re.sub(r'"_meta"\s*:\s*\{[^}]*\}', _blank, text)
    out = [" " if c != "\n" else "\n" for c in text]
    for m in TABLE_RE.finditer(text):
        s, e = m.start(1) + 1, m.end(1) - 1
        raw = text[s:e]
        raw = re.sub(r"\\.", "  ", raw)
        raw = re.sub(r"\\u[0-9a-fA-F]{4}", "      ", raw)
        out[s:e] = list(raw)
    return "".join(out)


# ---------------------------------------------------------------------------
# driver


def check_file(path: Path, kind: str, allow: set[str], phrases: list[str]):
    text = path.read_text(encoding="utf-8", errors="replace")
    if kind == "html":
        return check_html(text, allow, phrases)
    masked = strip_markdown(text) if kind == "md" else table_mask(text)
    return list(check_text(masked, allow, phrases, orig=text))


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="report public prose that is not lowercase")
    ap.add_argument("paths", nargs="*", help="files or directories (default: walk --root)")
    ap.add_argument("--root", default=str(DEFAULT_ROOT), help="tree root (default: repo root)")
    ap.add_argument("--json", action="store_true", help="machine-readable output")
    ap.add_argument(
        "--allow", default=str(DEFAULT_ALLOW), help="allow file (default: tools/style_allow.txt)"
    )
    args = ap.parse_args(argv)

    root = Path(args.root)
    if not root.is_dir():
        print(f"style_check: root is not a directory: {root}", file=sys.stderr)
        return 2
    allow, phrases = load_allow(Path(args.allow))
    files = select_files(root, args.paths)

    findings = []
    hit_files = set()
    for path, rel, kind in files:
        for line, col, word, ctx in check_file(path, kind, allow, phrases):
            findings.append({"path": rel, "line": line, "col": col, "word": word, "_ctx": ctx})
            hit_files.add(rel)

    if args.json:
        slim = [{k: v for k, v in f.items() if k != "_ctx"} for f in findings]
        print(json.dumps({"findings": slim, "files_checked": len(files)}, ensure_ascii=False))
    else:
        for f in findings:
            print(f"{f['path']}:{f['line']}:{f['col']}: {f['word']}: {f['_ctx']}")
        print(f"{len(findings)} findings in {len(hit_files)} files ({len(files)} files checked)")
    return 1 if findings else 0


if __name__ == "__main__":
    sys.exit(main())
