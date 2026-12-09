"""Workflow guard rails: no macOS runner on pull requests; the Mac check is its own workflow."""

from __future__ import annotations

from pathlib import Path

import yaml

WORKFLOWS = Path(__file__).resolve().parent.parent / ".github" / "workflows"


def _load(path: Path) -> dict:
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def _triggers(workflow: dict) -> set[str]:
    # PyYAML (YAML 1.1) parses the key `on` as boolean True.
    on = workflow.get("on", workflow.get(True))
    if isinstance(on, str):
        return {on}
    return set(on or [])


def _runs_on(job: dict) -> list[str]:
    runs_on = job.get("runs-on", [])
    return [runs_on] if isinstance(runs_on, str) else list(runs_on)


def test_no_macos_job_on_pull_request() -> None:
    files = sorted(WORKFLOWS.glob("*.yml"))
    assert files
    for path in files:
        workflow = _load(path)
        if "pull_request" not in _triggers(workflow):
            continue
        for name, job in workflow["jobs"].items():
            assert not any("macos" in r.lower() for r in _runs_on(job)), (
                f"{path.name}: job {name} runs on macOS and the workflow triggers on pull_request"
            )


def test_quickstart_macos_is_its_own_workflow() -> None:
    workflow = _load(WORKFLOWS / "quickstart-macos.yml")
    triggers = _triggers(workflow)
    # on demand only: macOS minutes cost 10x, and push runs were cancelled by newer pushes
    assert triggers == {"workflow_dispatch"}
    job = workflow["jobs"]["quickstart-macos"]
    assert job["timeout-minutes"] == 45
    assert any("macos" in r for r in _runs_on(job))


def test_ci_has_ubuntu_quickstart() -> None:
    ci = _load(WORKFLOWS / "ci.yml")
    assert "pull_request" in _triggers(ci)
    assert "quickstart-macos" not in ci["jobs"]
    job = ci["jobs"]["quickstart-ubuntu"]
    assert _runs_on(job) == ["ubuntu-latest"]
    assert any("quickstart_check.py" in step.get("run", "") for step in job["steps"])
