"""tools/translation_check.py against throwaway git repositories."""

from __future__ import annotations

import importlib.util
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
TOOL = ROOT / "tools" / "translation_check.py"

spec = importlib.util.spec_from_file_location("translation_check", TOOL)
tc = importlib.util.module_from_spec(spec)
sys.modules["translation_check"] = tc
spec.loader.exec_module(tc)

ENV = {
    **os.environ,
    "GIT_AUTHOR_NAME": "t",
    "GIT_AUTHOR_EMAIL": "t@example.com",
    "GIT_COMMITTER_NAME": "t",
    "GIT_COMMITTER_EMAIL": "t@example.com",
    "GIT_CONFIG_GLOBAL": os.devnull,
    "GIT_CONFIG_SYSTEM": os.devnull,
}


def git(repo: Path, *args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=repo, env=ENV, capture_output=True, text=True, check=True
    ).stdout.strip()


def commit(repo: Path, files: dict[str, str], message: str = "c") -> str:
    for rel, text in files.items():
        path = repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "-m", message)
    return git(repo, "rev-parse", "HEAD")


def marker(source: str, sha: str) -> str:
    return f"<!-- translation-of: {source} @ {sha} -->\nOla\n"


@pytest.fixture
def repo(tmp_path):
    git(tmp_path, "init", "-q")
    return tmp_path


def run(repo: Path, *extra: str):
    return subprocess.run(
        [sys.executable, str(TOOL), "--root", str(repo), *extra],
        capture_output=True,
        text=True,
        check=False,
    )


def test_fresh_translation_passes(repo):
    sha = commit(repo, {"README.md": "v1\n"})
    commit(repo, {"README.pt-BR.md": marker("README.md", sha)})
    done = run(repo)
    assert done.returncode == 0 and "::warning" not in done.stdout
    assert "1 translation(s) checked, 0 stale" in done.stdout


def test_stale_translation_warns_and_exits_zero(repo):
    sha = commit(repo, {"README.md": "v1\n"})
    commit(repo, {"README.pt-BR.md": marker("README.md", sha)})
    newer = commit(repo, {"README.md": "v2\n"})
    done = run(repo)
    assert done.returncode == 0
    assert done.stdout.startswith("::warning file=README.pt-BR.md::")
    assert newer[:12] in done.stdout


def test_strict_makes_stale_fail(repo):
    sha = commit(repo, {"README.md": "v1\n"})
    commit(repo, {"README.es.md": marker("README.md", sha)})
    commit(repo, {"README.md": "v2\n"})
    assert run(repo, "--strict").returncode == 1


def test_strict_is_fine_when_fresh(repo):
    sha = commit(repo, {"README.md": "v1\n"})
    commit(repo, {"README.es.md": marker("README.md", sha)})
    assert run(repo, "--strict").returncode == 0


def test_unrelated_changes_do_not_make_it_stale(repo):
    sha = commit(repo, {"README.md": "v1\n", "other.md": "a\n"})
    commit(repo, {"docs/fr/x.md": marker("README.md", sha)})
    commit(repo, {"other.md": "b\n"})
    assert "::warning" not in run(repo).stdout


def test_missing_sha_warns_and_exits_zero(repo):
    commit(repo, {"README.md": "v1\n", "README.fr.md": marker("README.md", "a" * 40)})
    done = run(repo)
    assert done.returncode == 0, done.stderr
    assert "::warning file=README.fr.md::Recorded commit aaaaaaaaaaaa is not in this branch" in (
        done.stdout
    )
    assert "re-record it" in done.stdout
    assert "1 with an unknown recorded commit" in done.stdout


def test_missing_sha_fails_when_strict(repo):
    commit(repo, {"README.md": "v1\n", "README.fr.md": marker("README.md", "a" * 40)})
    assert run(repo, "--strict").returncode == 1


def test_non_ancestor_sha_warns_without_stale_count(repo):
    commit(repo, {"README.md": "v1\n"})
    main = git(repo, "rev-parse", "--abbrev-ref", "HEAD")
    git(repo, "checkout", "-q", "-b", "side")
    side = commit(repo, {"README.md": "side\n"})
    git(repo, "checkout", "-q", main)
    commit(repo, {"README.es.md": marker("README.md", side)})
    commit(repo, {"README.md": "v2\n"})
    done = run(repo)
    assert done.returncode == 0, done.stderr
    assert "is not in this branch's history; re-record it" in done.stdout
    assert "out of date" not in done.stdout
    assert "0 stale, 1 with an unknown recorded commit" in done.stdout
    assert run(repo, "--strict").returncode == 1


def test_root_that_is_not_a_git_repo_is_exit_two(tmp_path):
    (tmp_path / "README.md").write_text("v1\n", encoding="utf-8")
    done = run(tmp_path)
    assert done.returncode == 2 and "not a git repository" in done.stderr


def test_missing_source_is_exit_two(repo):
    sha = commit(repo, {"README.md": "v1\n"})
    commit(repo, {"docs/fr/gone.md": marker("docs/gone.md", sha)})
    done = run(repo)
    assert done.returncode == 2 and "docs/gone.md" in done.stderr


def test_only_a_first_line_marker_counts(repo):
    sha = commit(repo, {"README.md": "v1\n"})
    commit(repo, {"notes.md": f"intro\n<!-- translation-of: README.md @ {sha} -->\n"})
    commit(repo, {"README.md": "v2\n"})
    done = run(repo)
    assert done.returncode == 0 and "0 translation(s) checked" in done.stdout


@pytest.mark.parametrize(
    "rel",
    [
        "README.pt-BR.md",
        "devices/band/dev-01/README.es.md",
        "docs/fr/start-here.md",
        "docs/pt-BR/ordering.md",
    ],
)
def test_translation_without_marker_warns_and_strict_fails(repo, rel):
    commit(repo, {"README.md": "v1\n", rel: "no marker here\n"})
    done = run(repo)
    assert done.returncode == 0
    assert f"::warning file={rel}::Translation has no valid first-line marker" in done.stdout
    assert "1 without a marker" in done.stdout
    assert run(repo, "--strict").returncode == 1


def test_marker_must_be_valid_to_count(repo):
    commit(repo, {"README.md": "v1\n", "README.es.md": "<!-- translation-of: README.md -->\nx\n"})
    assert "README.es.md::Translation has no valid" in run(repo).stdout


def test_files_that_are_not_translations_are_not_flagged(repo):
    commit(
        repo,
        {
            "README.md": "v1\n",
            "devices/band/dev-01/README.md": "page\n",
            "docs/cli.md": "x\n",
            "docs/other/x.md": "x\n",
            "platforms/p/README.md": "x\n",
        },
    )
    done = run(repo, "--strict")
    assert done.returncode == 0 and "0 without a marker" in done.stdout


def test_find_translations_reports_source_and_sha(repo):
    sha = commit(repo, {"README.md": "v1\n"})
    commit(repo, {"docs/es/start-here.md": marker("docs/start-here.md", sha)})
    found = tc.find_translations(repo)
    assert [(p.name, s, h) for p, s, h in found] == [("start-here.md", "docs/start-here.md", sha)]


def test_real_repo_translations_are_consistent():
    """Every translation in this repository points at a real source file. A marker sha that is
    not in local history only produces a warning, so it must not fail this test."""
    shallow = subprocess.run(
        ["git", "rev-parse", "--is-shallow-repository"], cwd=ROOT, capture_output=True, text=True
    ).stdout.strip()
    if shallow != "false":
        pytest.skip("needs full git history")
    done = run(ROOT)
    assert done.returncode == 0, done.stderr
    assert "FAILED" not in done.stderr
