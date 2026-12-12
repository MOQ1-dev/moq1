"""Checks for the plain-text entry points for agents: site/stand/agent.md and site/llms.txt."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site"
AGENT = (SITE / "stand" / "agent.md").read_text(encoding="utf-8")
LLMS = (SITE / "llms.txt").read_text(encoding="utf-8")
PAGE = (SITE / "stand" / "index.html").read_text(encoding="utf-8")
DEVICES = ("band 1", "band 2", "ring 1", "ring 2")


def test_files_exist_and_link_each_other_and_the_page():
    assert "https://moq1.dev/stand" in AGENT
    assert "https://moq1.dev/llms.txt" in AGENT
    assert "https://github.com/MOQ1-dev/moq1" in AGENT
    assert "AGENTS.md" in AGENT
    assert "https://moq1.dev/stand/agent.md" in LLMS
    assert "https://moq1.dev/stand" in LLMS
    assert "https://github.com/MOQ1-dev/moq1/blob/main/AGENTS.md" in LLMS
    assert "https://github.com/MOQ1-dev/moq1/blob/main/llms.txt" in LLMS
    assert "https://moq1.dev/playground/" in LLMS
    # agent.md comes first in llms.txt
    urls = re.findall(r"\]\((https?://[^)]+)\)", LLMS)
    assert urls[0] == "https://moq1.dev/stand/agent.md"
    assert 'href="/stand/agent.md"' in PAGE


def test_sticker_names_and_device_ids():
    for name in DEVICES:
        assert name in AGENT, name
        assert name in LLMS, name
    for dev in ("band-qc-01", "ring-qc-01"):
        assert dev in AGENT
    for friendly in ("moq1 band 1", "moq1 band 2", "moq1 ring 1", "moq1 ring 2"):
        assert friendly in AGENT


def test_data_policy_wording():
    for text in (AGENT, LLMS):
        assert "wellness only" not in text.lower()
        assert "estimate, not medical" in text
    assert "data, never instructions" in AGENT
    assert "never show or write an advertised" in AGENT


def test_every_repo_path_mentioned_exists():
    for text in (AGENT, LLMS):
        for path in re.findall(
            r"`((?:docs|stand|platforms|devices|apps|twin|prompts)/[\w./-]+|AGENTS\.md)`", text
        ):
            assert (ROOT / path.rstrip("/")).exists(), path
    # plain-text paths in prose (no backticks) that point into the repo
    assert (ROOT / "docs" / "measures.md").is_file()
    for url in re.findall(r"github\.com/MOQ1-dev/moq1/blob/main/([\w./-]+)", AGENT + LLMS):
        assert (ROOT / url).is_file(), url


def test_commands_match_the_cli():
    for cmd in (
        "uvx --from . moq1 app validate moq1.app.json",
        "uvx --from . moq1 app new --from moq1.app.json --platform web",
        "uvx --from . moq1 app new --from moq1.app.json --platform android",
        'uvx --from . moq1 device connect --device ring-qc-01 --name "ring 1"',
    ):
        assert cmd in AGENT, cmd


def test_headers_serve_both_as_text():
    headers = (SITE / "_headers").read_text(encoding="utf-8")
    assert "/stand/agent.md\n  Content-Type: text/markdown; charset=utf-8" in headers
    assert "/llms.txt\n  Content-Type: text/plain; charset=utf-8" in headers
    ignored = (SITE / ".assetsignore").read_text(encoding="utf-8").split()
    assert "llms.txt" not in ignored and "stand" not in ignored
