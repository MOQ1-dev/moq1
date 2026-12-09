"""Supply-chain checks on the GitHub workflows and the branch-protection settings."""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
WORKFLOWS = sorted((ROOT / ".github" / "workflows").glob("*.yml"))
USES = re.compile(r"^\s*(?:-\s+)?uses:\s*(\S+)", re.MULTILINE)
PINNED = re.compile(r"^[\w.-]+/[\w./-]+@[0-9a-f]{40}$")


def test_workflows_exist() -> None:
    names = {p.name for p in WORKFLOWS}
    assert {"ci.yml", "release.yml"} <= names


def test_every_action_is_pinned_to_a_full_sha() -> None:
    unpinned = []
    for wf in WORKFLOWS:
        for ref in USES.findall(wf.read_text(encoding="utf-8")):
            if ref.startswith("./"):
                continue
            if not PINNED.match(ref):
                unpinned.append(f"{wf.name}: {ref}")
    assert not unpinned, "actions must be pinned to a 40-hex commit SHA:\n" + "\n".join(unpinned)


def test_pinned_actions_carry_a_version_comment() -> None:
    for wf in WORKFLOWS:
        for line in wf.read_text(encoding="utf-8").splitlines():
            if USES.match(line) and not re.search(r"uses:\s*\./", line):
                assert re.search(r"#\s*v\d", line), (
                    f"{wf.name}: missing version comment: {line.strip()}"
                )


def test_ci_has_an_audit_job() -> None:
    text = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert re.search(r"^  audit:", text, re.MULTILINE)
    assert "pip-audit" in text
    assert "npm --prefix" in text and "audit --audit-level=high" in text


def _protection() -> dict:
    # an optional settings file: skipped when this checkout does not have it.
    path = ROOT / "publish" / "branch-protection.json"
    if not path.exists():
        pytest.skip("publish/branch-protection.json is not part of this checkout")
    return json.loads(path.read_text(encoding="utf-8"))


def test_branch_protection_settings() -> None:
    data = _protection()
    assert data["allow_force_pushes"] is False
    assert data["allow_deletions"] is False
    assert data["enforce_admins"] is True
    assert data["required_pull_request_reviews"]["required_approving_review_count"] >= 1
    assert data["required_status_checks"]["strict"] is True
    assert data["restrictions"] is None


def test_branch_protection_contexts_match_ci_jobs() -> None:
    data = _protection()
    text = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    jobs = set(re.findall(r"^  ([a-z][\w-]*):\s*$", text.split("\njobs:\n", 1)[1], re.MULTILINE))
    contexts = set(data["required_status_checks"]["contexts"])
    assert contexts
    for ctx in contexts:
        # matrix jobs show up as "name (value)"; compare on the job id
        assert ctx.split(" (")[0] in jobs, f"unknown check name: {ctx}"
