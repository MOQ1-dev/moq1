#!/usr/bin/env python3
"""Count how sure the specs are: every object with a `confidence`, grouped by value.

    uv run python tools/confidence_count.py              # every platform and device file
    uv run python tools/confidence_count.py --json       # same, as JSON
    uv run python tools/confidence_count.py FILE...      # only these spec files

Counts the file as written (not the merged spec), so a platform fact is counted once even when
several devices inherit it. Used for the before/after numbers of spec cross-checks.
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import Counter
from pathlib import Path
from typing import Any

from moq1.spec.loader import find_root, list_devices, list_platforms, read_yaml

LEVELS = ("verified", "vendor-doc", "community", "unknown")


def count(node: Any, tally: Counter[str]) -> Counter[str]:
    """Add every `confidence` value found anywhere under `node` to `tally`."""
    if isinstance(node, dict):
        value = node.get("confidence")
        if isinstance(value, str):
            tally[value] += 1
        for child in node.values():
            count(child, tally)
    elif isinstance(node, list):
        for child in node:
            count(child, tally)
    return tally


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("files", nargs="*", type=Path)
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args(argv)
    root = find_root()
    files = args.files or [*list_platforms(root), *list_devices(root)]
    report: dict[str, dict[str, int]] = {}
    total: Counter[str] = Counter()
    for path in files:
        tally = count(read_yaml(path), Counter())
        total.update(tally)
        try:
            name = str(path.resolve().relative_to(root))
        except ValueError:
            name = str(path)
        report[name] = {level: tally.get(level, 0) for level in LEVELS}
    report["total"] = {level: total.get(level, 0) for level in LEVELS}
    if args.json:
        print(json.dumps({"ok": True, "counts": report}, indent=2))
        return 0
    width = max(len(n) for n in report)
    print(f"{'file':<{width}}  " + "  ".join(f"{lv:>10}" for lv in LEVELS))
    for name, row in report.items():
        print(f"{name:<{width}}  " + "  ".join(f"{row[lv]:>10}" for lv in LEVELS))
    return 0


if __name__ == "__main__":
    sys.exit(main())
