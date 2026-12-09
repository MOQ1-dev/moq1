"""Every relative link in the repo's Markdown resolves to a file or a folder in the repo."""

import re
from pathlib import Path
from urllib.parse import unquote

import pytest

ROOT = Path(__file__).resolve().parent.parent

# Documents whose links are checked.
PATTERNS = [
    "README*.md",
    "AGENTS.md",
    "llms.txt",
    "ORDERING.md",
    "docs/**/*.md",
    "devices/**/README*.md",
    "integrations/**/*.md",
    "apps/**/README.md",
    "prompts/*.md",
    "examples/**/README.md",
]

# Link targets that are allowed to be missing, as repo-relative path prefixes.
ALLOWED_MISSING = {
    # The landing site may arrive after the docs that link to it; links are written ahead of it.
    "site",
}

EXCLUDED_PARTS = {"node_modules", ".git", ".venv", ".claude", "dist"}

FENCE = re.compile(r"^(```|~~~).*?^\1[^\n]*$", re.S | re.M)
INLINE_CODE = re.compile(r"`[^`\n]*`")
INLINE_LINK = re.compile(r"!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+(?:\"[^\"]*\"|'[^']*'))?\s*\)")
REFERENCE_LINK = re.compile(r"^\s{0,3}\[[^\]]+\]:\s+<?(\S+?)>?(?:\s+.*)?$", re.M)
EXTERNAL = re.compile(r"^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|//)")


def documents() -> list[Path]:
    found: set[Path] = set()
    for pattern in PATTERNS:
        for path in ROOT.glob(pattern):
            rel = path.relative_to(ROOT)
            if path.is_file() and not EXCLUDED_PARTS & set(rel.parts):
                found.add(path)
    return sorted(found)


def relative_links(text: str) -> list[str]:
    text = FENCE.sub("", text)
    text = INLINE_CODE.sub("", text)
    targets = INLINE_LINK.findall(text) + REFERENCE_LINK.findall(text)
    return [t for t in targets if not EXTERNAL.match(t) and not t.startswith("#")]


def resolve(doc: Path, target: str) -> Path:
    path = unquote(re.split(r"[#?]", target, maxsplit=1)[0])
    base = ROOT if path.startswith("/") else doc.parent
    return (base / path.lstrip("/")).resolve()


def is_allowed_missing(resolved: Path) -> bool:
    try:
        rel = resolved.relative_to(ROOT)
    except ValueError:
        return False
    return bool(rel.parts) and rel.parts[0] in ALLOWED_MISSING


def broken_links(doc: Path, text: str | None = None) -> list[str]:
    text = doc.read_text(encoding="utf-8") if text is None else text
    bad = []
    for target in relative_links(text):
        if not re.split(r"[#?]", target, maxsplit=1)[0]:
            continue  # only an anchor or a query
        resolved = resolve(doc, target)
        if not resolved.exists() and not is_allowed_missing(resolved):
            bad.append(target)
    return bad


def test_there_are_documents_to_check():
    names = {str(p.relative_to(ROOT)) for p in documents()}
    assert {"README.md", "AGENTS.md", "llms.txt", "ORDERING.md"} <= names
    assert "docs/white-label/fork-and-build.md" in names
    assert "integrations/gym-chain/README.md" in names
    assert "apps/whitelabel-web/README.md" in names
    assert not any("node_modules" in n for n in names)


@pytest.mark.parametrize("doc", documents(), ids=lambda p: str(p.relative_to(ROOT)))
def test_relative_links_resolve(doc):
    assert broken_links(doc) == [], f"broken relative links in {doc.relative_to(ROOT)}"


# --- the checker itself


def test_checker_finds_a_broken_link_and_ignores_the_rest(tmp_path):
    doc = ROOT / "README.md"
    text = "\n".join(
        [
            "[ok](README.md) [dir](docs/) [anchor](README.md#top) [only](#here)",
            "[web](https://example.com/x) [mail](mailto:a@b.c)",
            "![img](apps/whitelabel-web/public/logo.svg)",
            "[missing](docs/not-there.md) [missing-anchor](nope.md#x)",
            "`[code](ignored.md)`",
            "```",
            "[fenced](ignored-too.md)",
            "```",
            "[site](site/index.html) [site-dir](site/)",
            "[ref]: nowhere/ref.md",
        ]
    )
    assert broken_links(doc, text) == ["docs/not-there.md", "nope.md#x", "nowhere/ref.md"]


def test_the_allowlist_is_only_site():
    assert set(ALLOWED_MISSING) == {"site"}
