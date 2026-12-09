"""Render site/og.html to site/og.png (1200x630) with Playwright.

Run: uv run --with playwright python tools/gen_og.py
First time: uv run --with playwright playwright install chromium
"""

from pathlib import Path

from playwright.sync_api import sync_playwright

SITE = Path(__file__).resolve().parent.parent / "site"


def main() -> None:
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except Exception:  # bundled chromium not installed: use the system Chrome
            browser = p.chromium.launch(channel="chrome")
        page = browser.new_page(viewport={"width": 1200, "height": 630})
        page.goto((SITE / "og.html").as_uri())
        page.screenshot(path=str(SITE / "og.png"))
        browser.close()
    print(f"wrote {SITE / 'og.png'}")


if __name__ == "__main__":
    main()
