# site/

the MOQ1.dev front door: one static page in a terminal style whose [ENTER] opens our home, the
github org page (https://github.com/MOQ1-dev, which shows the manual's "start here"). no
framework, no external requests, no cookies. languages: EN, PT, ES, FR (auto-detected, `?lang=pt`
overrides).

## routes

- `/` the front door: one screen, in this order: a short terminal session typed out once,
  [ENTER] "build yourself" (the github org page) with a small hint under it ("press enter or
  click"), [L] (language), the blinking `C:\MOQ1>` prompt line, a copyable prompt for any agent,
  then the crew line and the legal line. nothing else; the other pages are linked from the
  manual's "start here".
- home is the github org page, https://github.com/MOQ1-dev: [ENTER] on the front door and every
  "back" command on the site ([ENTER] on `/legal/`, `/reserve/` and `/stand/`, [B] in the
  playground) go there; the back commands are labelled "back to MOQ1.dev". nothing on the site
  links `/` as home; the front door is for people who type moq1.dev.
- `/legal/` the full disclaimer and privacy text in four languages (the same text as the manual's
  pages 7 and 8). every site page, the playground and the hosted app end with one short line that
  links it (or the manual's pages).
- `/reserve/` the reservations note. all three are hand-written, in this folder.
- `/stand/` the page behind the QR code at a stand: the "send in your agent" challenge, two tracks
  (web, android), a copyable agent prompt, the device names and the twin fallback. same shell as
  `/reserve/`; its text is in the `stand*` keys of `site.js`, in four languages.
- `/stand/agent.md` and `/llms.txt` the plain-text entry points for an agent that got the stand's
  address from a photo or a scanned QR: numbered steps from zero (english only), and a short index.
  `_headers` serves them as text with a charset. the first block of `/stand/` points to the same
  steps.
- `/playground/` the playground ([apps/playground](../apps/playground/README.md)) and `/app/` the
  hosted white-label app ([apps/whitelabel-web](../apps/whitelabel-web/README.md)). both are build
  output (gitignored): build them before serving the folder. `.assetsignore` does not skip them.
  `_headers` gives each its own content security policy; only the same origin may frame `/app/*`.

## preview

```sh
python3 -m http.server -d site 8000
```

open http://localhost:8000. the page uses root-relative paths, so serve `site/` as the web root.
to include the playground and the app, build them first and serve with
`node apps/playground/scripts/serve-site.mjs 8000` (see [apps/playground](../apps/playground/README.md)).

## hosting

the page is plain static files: any static host works. the official copy runs on cloudflare
workers static assets (config in `wrangler.jsonc`, headers in `_headers`; `.assetsignore` keeps
non-site files out of the upload) and is deployed by the maintainers. the official addresses are
listed in [docs/official-sources.md](../docs/official-sources.md).

## the mark and the favicons

`favicon.ico`, `favicon.svg`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png` and
`mark-white.svg` are copies of the files in [brand/](../brand/README.md), written by
`uv run python tools/gen_brand.py`; `site.webmanifest` is hand-written. every page, the
playground and the hosted app link the same set from the site root (same origin, so the security
policy stays as it is). the mark is not under the open licences: see `brand/README.md`.

## open graph image

`og.png` is generated from `og.html`:

```sh
uv run --with playwright playwright install chromium
uv run --with playwright python tools/gen_og.py
```
