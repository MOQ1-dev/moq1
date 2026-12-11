"""Repository conventions from AGENTS.md that are cheap to check mechanically."""

import re
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent


def test_claude_md_is_agents_md():
    claude = ROOT / "CLAUDE.md"
    assert claude.is_symlink() and claude.readlink() == Path("AGENTS.md")


def test_agents_md_quickstart_has_the_readme_commands():
    text = (ROOT / "AGENTS.md").read_text()
    quickstart = text.split("## quickstart", 1)[1].split("\n## ", 1)[0]
    assert "available after" not in quickstart.lower()
    readme = (ROOT / "README.md").read_text()
    block = readme.split("<!-- quickstart:start -->", 1)[1].split("<!-- quickstart:end -->", 1)[0]
    for line in block.splitlines():
        if line.strip() and not line.startswith("```"):
            assert line in quickstart
    assert "uvx --from . moq1 mcp band-qc-01 --target twin" in quickstart


# Minimum list of agent products that public files must not name (extend freely). Matching is
# whole-word. Names that are also ordinary words are matched differently:
#   - UNAMBIGUOUS: case-insensitive everywhere.
#   - CAPITALISED: only the capitalised form ("Cursor", "Cody", "Amp", "Goose", "Grok"), so
#     lower-case "amp", the verb "grok" or a `cursor` variable in code is not a hit.
#   - "cursor" in prose files (md, txt, yaml, html text) is matched case-insensitively; the only
#     exemption is the CSS property `cursor:` inside .css files and <style> blocks.
UNAMBIGUOUS = re.compile(
    r"\b(claude|codex|copilot|gemini|windsurf|aider|chatgpt|openai|anthropic|cline|kiro|devin"
    r"|tabnine|junie|continue\.dev|replit agent|openclaw|opencode|hermes agent|kimi"
    r"|antigravity)\b",
    re.I,
)
CAPITALISED = re.compile(r"\b(Cursor|Cody|Amp|Goose|Grok)\b")
CURSOR_ANY_CASE = re.compile(r"\bcursor\b", re.I)
CSS_CURSOR = re.compile(r"\bcursor\s*:", re.I)
STYLE_BLOCK = re.compile(r"<style\b.*?</style>", re.I | re.S)
# File names and paths are not endorsements: the pointer file and the agent settings folder.
PATH_TOKENS = re.compile(r"CLAUDE\.md|\.claude\b")
PROSE_SUFFIXES = {".md", ".txt", ".yaml", ".yml", ".html", ".rst", ""}
# Everything tracked is scanned except these (folders named internal or publish, agent
# definitions, product pages, eval transcripts, tests, tool configuration, lock files, root
# notes that are not public documents).
ALLOWED_PREFIXES = ("docs/agents/", "docs/agent-eval/", "agents/", "tests/", ".claude")
ALLOWED_FILES = {"CLAUDE.md", ".gitignore"}
PUBLIC_ROOT_MD = re.compile(r"README(\.[A-Za-z-]+)?\.md|AGENTS\.md|SECURITY\.md|ORDERING\.md")
LOCK_NAMES = {"uv.lock", "package-lock.json", "pnpm-lock.yaml", "yarn.lock"}


def _in_scope(rel: str) -> bool:
    parts = rel.split("/")
    if len(parts) == 1 and rel.endswith(".md") and not PUBLIC_ROOT_MD.fullmatch(rel):
        return False  # a root note that is not a public document
    return (
        rel not in ALLOWED_FILES
        and not {"internal", "publish"} & set(parts[:-1])
        and not rel.startswith(ALLOWED_PREFIXES)
        and parts[-1] not in LOCK_NAMES
    )


def _tracked_files() -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True
    ).stdout.decode()
    return [p for p in out.split("\0") if p]


def _product_hits(rel: str, text: str) -> list[tuple[int, str]]:
    suffix = Path(rel).suffix.lower()
    text = PATH_TOKENS.sub("", text)
    if suffix == ".html":
        text = STYLE_BLOCK.sub("", text)
    hits = []
    for n, line in enumerate(text.splitlines(), 1):
        if suffix == ".css":
            line = CSS_CURSOR.sub("", line)
        found = UNAMBIGUOUS.search(line) or CAPITALISED.search(line)
        if not found and suffix in PROSE_SUFFIXES:
            found = CURSOR_ANY_CASE.search(line)
        if found:
            hits.append((n, line.strip()[:80]))
    return hits


def test_scope_rules():
    assert _in_scope("README.pt-BR.md") and _in_scope("docs/start-here.md")
    assert _in_scope("twin/cli.py") and _in_scope("devices/band/band-qc-01/README.md")
    assert _in_scope("pyproject.toml") and _in_scope("llms.txt")
    assert not _in_scope("docs/agents/mcp.md") and not _in_scope("docs/agent-eval/x.md")
    assert not _in_scope("NOTES.md") and not _in_scope("agents/reviewer.md")
    assert not _in_scope("a/internal/x.md") and not _in_scope("a/internal/b/x.md")
    assert not _in_scope("a/publish/x.py") and _in_scope("a/other/x.py")
    assert not _in_scope("tests/test_x.py") and not _in_scope(".claude/agents")


@pytest.mark.parametrize(
    "name",
    ["Claude", "Codex", "Copilot", "Gemini", "Windsurf", "Aider", "Cline", "Kiro", "Devin"]
    + ["Cody", "Tabnine", "Junie", "Amp", "Continue.dev", "Replit Agent", "Cursor", "OpenAI"]
    + ["OpenClaw", "OpenCode", "Hermes Agent", "Kimi", "Grok", "Antigravity", "Goose"],
)
def test_product_names_are_detected(name):
    assert _product_hits("docs/x.md", f"ask {name} to do it")
    assert _product_hits("docs/x.md", f"ask {name.upper()} to do it") or name in (
        "Cody",
        "Amp",
        "Goose",
        "Grok",
    )


def test_product_matching_edge_cases():
    assert _product_hits("docs/x.md", "ask cursor to do it")  # prose: any case
    assert not _product_hits("site/a.css", "button { cursor: pointer; }")  # CSS property
    assert _product_hits("site/a.md", "cursor: your agent")  # no exemption in prose
    assert not _product_hits("site/a.html", "<style>a { cursor: pointer }</style><p>hi</p>")
    assert not _product_hits("sdk/a.ts", "let cursor = next; const amp = 1;")  # code identifiers
    assert not _product_hits("docs/x.md", "claudette, a continue button, &amp;")  # whole words
    assert not _product_hits("docs/x.md", "see CLAUDE.md and .claude/agents")  # file names


def test_claude_md_pointer_is_a_symlink_to_agents_md():
    claude = ROOT / "CLAUDE.md"
    assert claude.is_symlink() and claude.readlink() == Path("AGENTS.md")
    assert (ROOT / "AGENTS.md").is_file() and not (ROOT / "AGENTS.md").is_symlink()


def test_public_files_name_no_agent_products():
    offenders = []
    for rel in _tracked_files():
        path = ROOT / rel
        if not _in_scope(rel) or path.is_symlink() or not path.is_file():
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue  # binary
        offenders += [f"{rel}:{n}: {line}" for n, line in _product_hits(rel, text)]
    assert not offenders, "agent product names in public files (say 'your agent'):\n" + "\n".join(
        offenders
    )


def test_agents_md_language_rule_and_index():
    text = (ROOT / "AGENTS.md").read_text()
    assert "builder's language" in text
    for path in (
        "sdk/ts/",
        "apps/whitelabel-web/",
        "docs/white-label/fork-and-build.md",
        "integrations/",
        "site/",
    ):
        assert path in text, f"AGENTS.md should index {path}"


# The org handle is spelled MOQ1-dev in URLs; the lowercase spelling is the old one.
OLD_ORG_URL = re.compile(r"github(?:usercontent)?\.com[/:]moq1-dev(?![\w-])")


def _tracked_texts():
    for rel in _tracked_files():
        path = ROOT / rel
        # the publish folder holds term lists that name the old spelling on purpose
        if rel.startswith(("tests/", "publish/")) or path.is_symlink() or not path.is_file():
            continue
        try:
            yield rel, path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue  # binary


def test_old_org_url_pattern():
    assert OLD_ORG_URL.search("git clone https://github.com/moq1-dev/moq1")
    assert OLD_ORG_URL.search("git@github.com:moq1-dev/moq1.git")
    assert OLD_ORG_URL.search("https://raw.githubusercontent.com/moq1-dev/moq1/main/x")
    assert not OLD_ORG_URL.search("https://github.com/MOQ1-dev/moq1")
    assert not OLD_ORG_URL.search("https://github.com/moq1-dev-x/moq1")


def test_org_urls_use_the_org_handle_spelling():
    offenders = [
        f"{rel}:{n}: {line.strip()[:80]}"
        for rel, text in _tracked_texts()
        for n, line in enumerate(text.splitlines(), 1)
        if OLD_ORG_URL.search(line)
    ]
    assert not offenders, "use github.com/MOQ1-dev/...:\n" + "\n".join(offenders)


PUBLIC_REPO_URL = "https://github.com/MOQ1-dev/moq1"


def _public_facing_docs() -> list[str]:
    """Docs a builder reads: they point at the public code repo, never the private one."""
    return [
        rel
        for rel in _tracked_files()
        if re.fullmatch(r"README(\.[A-Za-z-]+)?\.md", rel)
        or re.fullmatch(r"docs/(?:[A-Za-z-]+/)?start-here\.md", rel)
        or rel.startswith(("docs/integrate/", "docs/white-label/"))
        or rel == "AGENTS.md"
    ]


def test_public_docs_link_the_public_repo():
    for rel in ("README.md", "AGENTS.md", "docs/start-here.md"):
        text = (ROOT / rel).read_text()
        assert PUBLIC_REPO_URL in text, f"{rel} should link {PUBLIC_REPO_URL}"
    # the clone command in every README translation and start-here translation
    for rel in _public_facing_docs():
        text = (ROOT / rel).read_text()
        if "git clone" in text and "MOQ1-dev" in text:
            assert f"git clone {PUBLIC_REPO_URL} " in text, rel


LANGS = ("pt-BR", "es", "fr")

# the mark opens every README, above the title: white in dark mode, black in light mode
MARK = (
    '<picture><source media="(prefers-color-scheme: dark)" srcset="brand/moq1-mark-white.svg">'
    '<img src="brand/moq1-mark-black.svg" alt="MOQ1" width="72" height="72"></picture>'
)


def test_readme_landing_page_shape():
    lines = (ROOT / "README.md").read_text().splitlines()
    assert lines[0] == MARK
    assert lines[2] == "# MOQ: 1."
    assert lines[4] == "EN · [PT](README.pt-BR.md) · [ES](README.es.md) · [FR](README.fr.md)"
    text = "\n".join(lines)
    headings = [line[3:] for line in lines if line.startswith("## ")]
    # all prose is lowercase; the manual link comes first, then the quickstart, then the links.
    assert headings == ["links", "devices"]
    assert text.index("https://github.com/MOQ1-dev/manual") < text.index("<!-- quickstart:start")
    assert text.count("<!-- devices:start -->") == 1
    assert "https://moq1.dev/playground/" in text
    assert "workers.dev" not in text
    assert "AGENTS.md" in text and "prompts/" in text and "docs/overview.md" in text
    assert "discord" not in text and "## disclaimer" not in text
    assert "provided as-is, under the" not in text
    _assert_legal_line(lines, "", "legal: wellness, not medical · provided as-is · ")


def _assert_legal_line(lines: list[str], folder: str, prefix: str) -> None:
    last = [line for line in lines if line.strip()][-1]
    base = "https://github.com/MOQ1-dev/manual/blob/main/" + folder
    assert last.startswith(prefix), last
    assert f"]({base}7%20-%20disclaimer.md)" in last
    assert f"]({base}8%20-%20privacy.md)" in last
    assert sum(1 for line in lines if "disclaimer.md" in line) == 1


OVERVIEW_LINKS = (
    "https://github.com/MOQ1-dev/manual",
    "https://moq1.dev/playground/",
    "start-here.md",
    "CATALOG.md",
    "apps/whitelabel-web/",
    "fork-and-build.md",
    "integrate/README.md",
    "AGENTS.md",
    "cli.md",
    "agents/mcp.md",
    "agents/README.md",
    "prompts/",
    "SECURITY.md",
    "official-sources.md",
    "verify-releases.md",
    "LICENSE",
    "NOTICE",
    "discord",
)


@pytest.mark.parametrize("rel", ["docs/overview.md"] + [f"docs/{x}/overview.md" for x in LANGS])
def test_overview_holds_the_moved_readme_links(rel):
    text = (ROOT / rel).read_text()
    for link in OVERVIEW_LINKS:
        assert link in text, f"{rel} should keep {link}"
    assert "ordering" in text.lower() or "ORDERING.md" in text
    assert "disclaimer.md" in text and "provided as-is, under the" not in text


@pytest.mark.parametrize(
    ("rel", "lang", "prefix"),
    [
        ("README.pt-BR.md", "pt-BR", "legal: bem-estar, não médico · fornecido no estado em que "),
        ("README.es.md", "es", "legal: bienestar, no médico · proporcionado tal cual · "),
        ("README.fr.md", "fr", "légal : bien-être, pas médical · fourni tel quel · "),
    ],
)
def test_translated_readme_legal_line(rel, lang, prefix):
    lines = (ROOT / rel).read_text().splitlines()
    # the Manual keeps its languages under translations/, in lowercase
    _assert_legal_line(lines, f"translations/{lang.lower()}/", prefix)
    assert f"docs/{lang}/overview.md" in "\n".join(lines)


@pytest.mark.parametrize("rel", ["README.md", "AGENTS.md", "llms.txt", "ORDERING.md"])
def test_public_root_prose_is_lowercase_in_headings(rel):
    # headings are prose; only the title line of AGENTS.md (a file name) keeps capitals
    for line in (ROOT / rel).read_text().splitlines():
        if line.startswith("## "):
            heading = re.sub(r"`[^`]*`|\*\*MOQ: 1\.\*\*|\b[A-Z]{2,}[A-Za-z0-9-]*\b", "", line)
            assert heading == heading.lower(), f"{rel}: heading is not lowercase: {line}"


TRANSLATIONS = {
    "README.pt-BR.md": (
        "README.md",
        "[EN](README.md) · PT · [ES](README.es.md) · [FR](README.fr.md)",
    ),
    "README.es.md": (
        "README.md",
        "[EN](README.md) · [PT](README.pt-BR.md) · ES · [FR](README.fr.md)",
    ),
    "README.fr.md": (
        "README.md",
        "[EN](README.md) · [PT](README.pt-BR.md) · [ES](README.es.md) · FR",
    ),
    "docs/pt-BR/start-here.md": ("docs/start-here.md", None),
    "docs/es/start-here.md": ("docs/start-here.md", None),
    "docs/fr/start-here.md": ("docs/start-here.md", None),
    "docs/pt-BR/ordering.md": ("ORDERING.md", None),
    "docs/es/ordering.md": ("ORDERING.md", None),
    "docs/fr/ordering.md": ("ORDERING.md", None),
    "docs/pt-BR/overview.md": ("docs/overview.md", None),
    "docs/es/overview.md": ("docs/overview.md", None),
    "docs/fr/overview.md": ("docs/overview.md", None),
}


@pytest.mark.parametrize(("rel", "expected"), TRANSLATIONS.items())
def test_translation_records_its_source_and_keeps_commands(rel, expected):
    source, switcher = expected
    lines = (ROOT / rel).read_text().splitlines()
    assert re.fullmatch(rf"<!-- translation-of: {re.escape(source)} @ [0-9a-f]{{40}} -->", lines[0])
    if switcher:
        assert lines[1] == MARK and lines[3] == "# MOQ: 1." and lines[5] == switcher
    text = "\n".join(lines)
    english = (ROOT / source).read_text()
    for line in english.splitlines():
        if line.startswith(("uvx --from . moq1", "git clone")) and rel != "ORDERING.md":
            assert line in text, f"{rel} must keep the command line: {line}"
    if "ordering" in rel:
        assert "https://moq1.dev/reserve" in text


DEVICE = "devices/band/band-qc-01"


def _spec():
    from moq1.spec import load_spec

    return load_spec(ROOT / DEVICE / "device.yaml", ROOT)


def _spec_counts() -> tuple[int, int]:
    """(commands the app sends, reports the band sends) from the merged spec."""
    spec = _spec()
    return len(spec["commands"]), len(spec["notifications"])


def _sensor_rows() -> list[tuple[str, str]]:
    """(part, confidence) for every sensor with a known part, from the merged spec."""
    return [(s["part"], s["confidence"]) for s in _spec()["sensors"] if s.get("part")]


def _sensor_row_present(text: str, part: str, confidence: str) -> bool:
    """A table row for the part (pages are lower-case; the spec keeps the part's casing)."""
    pattern = rf"\| {re.escape(part)} \|.*\| `{confidence}` \|"
    return re.search(pattern, text, re.IGNORECASE) is not None


def test_device_page_content():
    text = (ROOT / DEVICE / "README.md").read_text()
    photos = sorted((ROOT / DEVICE / "images").glob("*.webp"))
    assert 1 <= len(photos) <= 6
    for photo in photos:
        assert photo.name.isascii() and photo.stat().st_size < 150 * 1024, photo.name
        assert f"(images/{photo.name})" in text, photo.name
    assert "photo-placeholder.svg" not in text
    assert _sensor_rows()
    for part, confidence in _sensor_rows():
        assert _sensor_row_present(text, part, confidence), part
    assert "`verified`" in text and "maker-a" in text
    n_cmd, n_rep = _spec_counts()
    assert f"{n_cmd} commands the app sends and {n_rep} report the band sends" in text
    assert f"({n_cmd + n_rep} in total)" in text
    assert "only a few commands are verified on a real band so far" in text
    assert "https://moq1.dev/reserve" in text and "18" in text and "guardian" in text
    assert "this folder holds" in text and "hardware.md" in text


AGE_RULE = {"pt-BR": "18 anos", "es": "18 años", "fr": "18 ans"}


@pytest.mark.parametrize("lang", ["pt-BR", "es", "fr"])
def test_device_page_translations(lang):
    lines = (ROOT / DEVICE / f"README.{lang}.md").read_text().splitlines()
    assert re.fullmatch(rf"<!-- translation-of: {DEVICE}/README\.md @ [0-9a-f]{{40}} -->", lines[0])
    assert lines[1] == "# band-qc-01" and "[EN](README.md)" in lines[3]
    text = "\n".join(lines)
    n_cmd, n_rep = _spec_counts()
    assert re.search(rf"\b{n_cmd}\b.*\b{n_rep}\b.*\b{n_cmd + n_rep}\b", text)
    for part, confidence in _sensor_rows():
        assert _sensor_row_present(text, part, confidence), part
    assert "https://moq1.dev/reserve" in text and AGE_RULE[lang] in text
    assert "uvx --from . moq1 twin band-qc-01" in text


def test_ordering_has_reserve_placeholder_and_no_prices():
    text = (ROOT / "ORDERING.md").read_text()
    assert "https://moq1.dev/reserve" in text
    assert "18" in text and "guardian" in text
    assert not re.search(r"[$€£]\s?\d|\d\s?(USD|EUR)", text)
