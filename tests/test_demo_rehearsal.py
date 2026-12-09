"""tools/demo_rehearsal.py: the headless walk of docs/demo/script.md passes once."""

import asyncio
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOL = ROOT / "tools" / "demo_rehearsal.py"


def _load():
    spec = importlib.util.spec_from_file_location("demo_rehearsal", TOOL)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_script_targets_are_read_from_the_script():
    targets = _load().script_targets(ROOT)
    assert sorted(targets) == [1, 2, 3, 4, 5, 6]
    assert targets[1] == ("front door", 60)
    assert targets[3][1] == 150


def test_static_checks_fail_when_the_files_are_missing(tmp_path):
    rehearsal = _load()
    ok, detail = rehearsal.check_front_door(tmp_path)
    assert not ok and "missing" in detail
    (tmp_path / "ORDERING.md").write_text("one unit only")
    ok, detail = rehearsal.check_ordering(tmp_path)
    assert not ok and "pilot" in detail


def test_one_full_rehearsal_passes_and_prints_a_table():
    rehearsal = _load()
    rows = asyncio.run(rehearsal.rehearse(ROOT))
    assert [r["segment"] for r in rows] == [1, 2, 3, 4, 5, 6]
    assert all(r["ok"] for r in rows), [r for r in rows if not r["ok"]]
    assert all(r["measured_s"] >= 0 and r["target_s"] > 0 for r in rows)
    text = rehearsal.table(rows)
    assert "6 of 6 segments passed" in text and "real band" in text
    json.dumps(rows)  # the --json form is plain data
