"""The README quickstart block must stay parseable by tools/quickstart_check.py."""

from __future__ import annotations

import importlib.util
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
TOOL = ROOT / "tools" / "quickstart_check.py"


@pytest.fixture(scope="module")
def qc():
    spec = importlib.util.spec_from_file_location("quickstart_check", TOOL)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_real_readme_block(qc):
    cmds = qc.extract_commands((ROOT / "README.md").read_text(encoding="utf-8"))
    assert cmds == [
        "uvx --from . moq1 twin band-qc-01",
        "uvx --from . moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43",
    ]


def test_clone_and_cd_are_skipped(qc):
    text = (
        "<!-- quickstart:start -->\n```sh\ngit clone x && cd moq1\nuvx m twin d\n```\n"
        "<!-- quickstart:end -->"
    )
    assert qc.extract_commands(text) == ["uvx m twin d"]


def test_block_without_twin_is_an_error(qc):
    text = "<!-- quickstart:start -->\n```sh\necho hi\n```\n<!-- quickstart:end -->"
    with pytest.raises(qc.QuickstartError, match="twin"):
        qc.extract_commands(text)


def test_missing_block_is_an_error(qc):
    with pytest.raises(qc.QuickstartError):
        qc.extract_commands("no block here")


def test_empty_block_is_an_error(qc):
    with pytest.raises(qc.QuickstartError):
        qc.extract_commands(
            "<!-- quickstart:start -->\n```sh\ngit clone x\n```\n<!-- quickstart:end -->"
        )


def test_list_flag_prints_commands():
    out = subprocess.run(
        [sys.executable, str(TOOL), "--list"], capture_output=True, text=True, check=True
    )
    lines = out.stdout.strip().splitlines()
    assert lines[0] == "uvx --from . moq1 twin band-qc-01"
    assert len(lines) == 2
