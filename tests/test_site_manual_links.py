"""Every link into the public Manual repo must point at a path that exists there.

It reads the site, the READMEs, the overviews and the org profile (the profile is private and
absent from the public mirror; a missing source is skipped).

The Manual is a separate repository. Point MOQ1_MANUAL_DIR at a checkout of it, or keep it in a
sibling folder named moq1-manual next to this repository. With neither, the test skips locally
and fails when CI is set.
"""

import os
import re
from pathlib import Path
from urllib.parse import unquote

import pytest

REPO = Path(__file__).resolve().parent.parent
SITE = REPO / "site"
SOURCES = [
    SITE / "index.html",
    SITE / "site.js",
    *sorted((SITE / "reserve").glob("*")),
    *sorted((SITE / "legal").glob("*")),
    *sorted(REPO.glob("README*.md")),
    REPO / "docs" / "overview.md",
    *sorted((REPO / "docs").glob("*/overview.md")),
    REPO / "publish" / "org-profile" / "README.md",
]
LINK = re.compile(r"https://github\.com/MOQ1-dev/manual/(?:blob|tree)/main/([^\s\"'<>)?#]+)")


def manual_links() -> list[tuple[str, str]]:
    found = []
    for path in SOURCES:
        if path.is_file():
            for rel in LINK.findall(path.read_text(encoding="utf-8")):
                found.append((path.relative_to(REPO).as_posix(), unquote(rel).rstrip("/")))
    return found


def manual_dir() -> Path | None:
    env = os.environ.get("MOQ1_MANUAL_DIR")
    candidate = Path(env) if env else REPO.parent / "moq1-manual"
    return candidate if candidate.is_dir() else None


def test_front_door_links_into_the_manual_exist():
    links = manual_links()
    assert links, "the site should link into the Manual (its language pages, disclaimer, privacy)"
    root = manual_dir()
    if root is None:
        if os.environ.get("CI"):
            pytest.fail("CI is set but no Manual checkout was found (set MOQ1_MANUAL_DIR)")
        pytest.skip("no Manual checkout (set MOQ1_MANUAL_DIR)")
    for name, rel in links:
        assert (root / rel).exists(), f"{name} links to a missing Manual path: {rel}"


def test_link_extraction_handles_encoded_paths():
    links = manual_links()
    assert ("site/legal/index.html", "7 - disclaimer.md") in links
    assert ("site/site.js", "translations/pt-br/README.md") in links
    assert ("README.fr.md", "translations/fr/8 - privacy.md") in links
