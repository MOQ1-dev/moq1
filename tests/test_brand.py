"""The MOQ1 mark: the files in brand/, the licence exception, and the favicon set on every page."""

import json
import re
import struct
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
BRAND = ROOT / "brand"
SITE = ROOT / "site"

MASTERS = ("moq1-mark-black", "moq1-mark-white", "moq1-icon-dark", "moq1-icon-light")
MARK_SIZES = (16, 32, 48, 180, 192, 512, 1024)
ICON_SIZES = (16, 32, 48, 180, 192, 512)

FAVICON_LINKS = (
    '<link rel="icon" href="/favicon.ico" sizes="48x48">',
    '<link rel="icon" href="/favicon.svg" type="image/svg+xml">',
    '<link rel="apple-touch-icon" href="/apple-touch-icon.png">',
    '<link rel="manifest" href="/site.webmanifest">',
)
# every page served from the site: the three static pages and the playground's source page
SERVED_PAGES = (
    SITE / "index.html",
    SITE / "legal" / "index.html",
    SITE / "reserve" / "index.html",
    ROOT / "apps" / "playground" / "index.html",
)
MARK_IMG = re.compile(r'<img class="mark" src="/mark-white\.svg" alt="" aria-hidden="true"[^>]*>')


def png_size(path: Path) -> tuple[int, int]:
    head = path.read_bytes()[:24]
    assert head[:8] == b"\x89PNG\r\n\x1a\n", path.name
    return struct.unpack(">II", head[16:24])


@pytest.mark.parametrize("name", MASTERS)
def test_masters_are_square_black_and_white_svgs(name):
    svg = (BRAND / f"{name}.svg").read_text(encoding="utf-8")
    assert 'viewBox="0 0 512 512"' in svg
    assert set(re.findall(r'fill="([^"]+)"', svg)) <= {"#000", "#fff"}, name
    assert "<script" not in svg and "href" not in svg, name


def test_generated_files_exist_at_their_size():
    for colour in ("black", "white"):
        for size in MARK_SIZES:
            assert png_size(BRAND / "png" / f"moq1-mark-{colour}-{size}.png") == (size, size)
    for tone in ("dark", "light"):
        for size in ICON_SIZES:
            assert png_size(BRAND / "png" / f"moq1-icon-{tone}-{size}.png") == (size, size)
    ico = (BRAND / "favicon.ico").read_bytes()
    assert ico[:4] == b"\x00\x00\x01\x00" and struct.unpack("<H", ico[4:6])[0] == 3
    assert (ROOT / "tools" / "gen_brand.py").is_file()


def test_site_copies_match_brand():
    pairs = {
        "favicon.ico": BRAND / "favicon.ico",
        "favicon.svg": BRAND / "moq1-icon-dark.svg",
        "mark-white.svg": BRAND / "moq1-mark-white.svg",
        "apple-touch-icon.png": BRAND / "png" / "moq1-icon-dark-180.png",
        "icon-192.png": BRAND / "png" / "moq1-icon-dark-192.png",
        "icon-512.png": BRAND / "png" / "moq1-icon-dark-512.png",
    }
    for name, source in pairs.items():
        assert (SITE / name).read_bytes() == source.read_bytes(), name
    manifest = json.loads((SITE / "site.webmanifest").read_text(encoding="utf-8"))
    assert manifest["name"] == "MOQ1.dev"
    for icon in manifest["icons"]:
        assert icon["src"].startswith("/") and (SITE / icon["src"][1:]).is_file(), icon
    assert {icon["sizes"] for icon in manifest["icons"]} == {"192x192", "512x512"}


def test_brand_readme_states_the_licence_exception():
    text = (BRAND / "README.md").read_text(encoding="utf-8")
    assert "not under the open licences" in text
    assert "Apache-2.0" in text and "CC BY 4.0" in text
    assert "may not use the mark or present itself as MOQ1" in text
    assert "forks are not\nMOQ1" in text or "forks are not MOQ1" in text
    for rule in ("black or white only", "never stretch", "clear space", "minimum size"):
        assert rule in text, rule
    notice = (ROOT / "NOTICE").read_text(encoding="utf-8")
    assert "The MOQ1 name and mark" in notice and "Forks are not MOQ1." in notice
    for rel in (
        "docs/overview.md",
        "docs/pt-BR/overview.md",
        "docs/es/overview.md",
        "docs/fr/overview.md",
    ):
        assert "brand/README.md" in (ROOT / rel).read_text(encoding="utf-8"), rel


@pytest.mark.parametrize("page", SERVED_PAGES, ids=lambda p: str(p.relative_to(ROOT)))
def test_every_served_page_links_the_favicon_set(page):
    head = page.read_text(encoding="utf-8").split("</head>", 1)[0]
    for link in FAVICON_LINKS:
        assert link in head, (page.name, link)


def test_hosted_app_gets_the_favicon_set_only_in_site_mode():
    config = (ROOT / "apps" / "whitelabel-web" / "vite.config.ts").read_text(encoding="utf-8")
    for link in FAVICON_LINKS:
        assert link in config, link
    assert 'mode === "site" ?' in config and "siteFavicons(mode)" in config
    # a fork's own build keeps the brand's icon
    app_index = (ROOT / "apps" / "whitelabel-web" / "index.html").read_text(encoding="utf-8")
    assert '<link rel="icon" href="logo.svg" />' in app_index and "favicon" not in app_index
    built = SITE / "app" / "index.html"
    if built.exists():  # build output, present after `npm run build:site`
        text = built.read_text(encoding="utf-8")
        assert all(link in text for link in FAVICON_LINKS) and "logo.svg" not in text


@pytest.mark.parametrize(
    "page",
    [
        SITE / "index.html",
        SITE / "legal" / "index.html",
        ROOT / "apps" / "playground" / "index.html",
    ],
    ids=lambda p: str(p.relative_to(ROOT)),
)
def test_small_decorative_mark_on_the_page(page):
    text = page.read_text(encoding="utf-8")
    body = text.split("<body", 1)[1]
    found = MARK_IMG.findall(body)
    assert len(found) == 1, page
    width = int(re.search(r'width="(\d+)"', found[0]).group(1))
    assert 28 <= width <= 40, width


def test_front_door_mark_sits_above_the_session_and_the_hero_line_stays_text():
    index = (SITE / "index.html").read_text(encoding="utf-8")
    main = index.split("<main", 1)[1]
    assert main.index('class="mark"') < main.index('id="session"')
    assert '<h1 class="crew" data-i18n="crew">' in main


def test_social_preview_carries_the_mark_and_the_hero_line():
    og = (SITE / "og.html").read_text(encoding="utf-8")
    assert 'src="mark-white.svg"' in og
    assert "MOQ1.dev, from a small crew of curious people in shenzhen" in og
    assert png_size(SITE / "og.png") == (1200, 630)


def test_publish_allowlist_carries_brand():
    allowlist = ROOT / "publish" / "allowlist.txt"
    if not allowlist.exists():
        pytest.skip("the publish allowlist is not part of this checkout")
    lines = [line.strip() for line in allowlist.read_text(encoding="utf-8").splitlines()]
    assert "brand/" in lines and "!brand/" not in lines
