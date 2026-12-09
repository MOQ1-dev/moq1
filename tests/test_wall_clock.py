"""The test clock seam: pinning the host clock reaches the twin and the verifier.

If a module of the package starts reading local wall-clock time with ``datetime.now()``, add it
to ``WALL_CLOCK_MODULES`` in conftest.py; the scan below fails until it is listed.
"""

from __future__ import annotations

import ast
import importlib
from datetime import datetime, timedelta

from conftest import MIDDAY, ROOT, WALL_CLOCK_MODULES, pin_wall_clock

from moq1.core import DeviceState

CLOCK_READS = {("datetime", "now"), ("datetime", "today"), ("date", "today")}


def _reads_local_wall_clock(tree: ast.AST) -> bool:
    """``datetime.now`` (called without a time zone, or passed on as in ``DeviceClock``), or
    ``date.today`` / ``datetime.today``."""
    with_zone = {
        id(n.func) for n in ast.walk(tree) if isinstance(n, ast.Call) and (n.args or n.keywords)
    }
    return any(
        isinstance(n, ast.Attribute)
        and isinstance(n.value, ast.Name)
        and (n.value.id, n.attr) in CLOCK_READS
        and id(n) not in with_zone
        for n in ast.walk(tree)
    )


def test_every_wall_clock_reader_is_pinned():
    package = ROOT / "twin"
    readers = set()
    for path in sorted(package.rglob("*.py")):
        if _reads_local_wall_clock(ast.parse(path.read_text(encoding="utf-8"))):
            parts = path.relative_to(package).with_suffix("").parts
            readers.add(".".join(("moq1", *(p for p in parts if p != "__init__"))))
    assert readers == set(WALL_CLOCK_MODULES), "update WALL_CLOCK_MODULES in conftest.py"


def test_pinned_clock_reaches_every_wall_clock_module(monkeypatch):
    just_after_midnight = datetime(2026, 12, 10, 0, 5)
    pin_wall_clock(monkeypatch, just_after_midnight)
    for name in WALL_CLOCK_MODULES:
        now = importlib.import_module(name).datetime.now()
        assert timedelta(0) <= now - just_after_midnight < timedelta(seconds=5), name
    state = DeviceState.seeded()
    assert state.today() == just_after_midnight.date()
    assert state.clock.now().hour == 0


def test_midday_fixture_pins_the_twin(midday):
    assert DeviceState.seeded().clock.now().hour == MIDDAY.hour
