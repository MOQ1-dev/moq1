#!/usr/bin/env python3
"""Generate ``apps/shared/privacy/regions.json`` from ``docs/compliance/checklist.yaml``.

    uv run python tools/gen_privacy_regions.py            # write the file
    uv run python tools/gen_privacy_regions.py --check    # exit 1 if the file is out of date

The logic lives in ``moq1.compliance.app_regions``; this is the thin wrapper.
"""

from __future__ import annotations

import argparse
import sys

from moq1 import compliance
from moq1.spec import find_root

CMD = "uv run python tools/gen_privacy_regions.py"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="exit 1 if the file is stale")
    args = parser.parse_args(argv)
    root = find_root()
    path = root / compliance.REGIONS_FILE
    try:
        text = compliance.app_regions_text(root)
    except compliance.ComplianceError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    if args.check:
        current = path.read_text(encoding="utf-8") if path.is_file() else None
        if current != text:
            print(f"{compliance.REGIONS_FILE.as_posix()} is stale; run: {CMD}", file=sys.stderr)
            return 1
        print(f"{compliance.REGIONS_FILE.as_posix()} is up to date")
        return 0
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
    print(f"wrote {compliance.REGIONS_FILE.as_posix()}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
