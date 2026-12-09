#!/usr/bin/env python3
"""Generate the protocol docs from the specs. Thin wrapper over ``moq1.docs``.

    uv run python tools/gen_docs.py            # write generated files
    uv run python tools/gen_docs.py --check    # exit 1 if any generated file is out of date

Same as ``moq1 docs [--check]``.
"""

from __future__ import annotations

import sys

from moq1.cli import main

if __name__ == "__main__":
    sys.exit(main(["docs", *sys.argv[1:]]))
