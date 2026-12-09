#!/usr/bin/env python3
"""Generate the device SDK from the specs. Thin wrapper over ``moq1 sdk``.

    uv run python tools/gen_sdk.py            # write generated files
    uv run python tools/gen_sdk.py --check    # exit 1 if any generated file is out of date

Same as ``moq1 sdk [--check]``.
"""

from __future__ import annotations

import sys

from moq1.cli import main

if __name__ == "__main__":
    sys.exit(main(["sdk", *sys.argv[1:]]))
