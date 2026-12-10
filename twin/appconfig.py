"""The studio's config file (``moq1.app.json``): load, validate, resolve and turn into an app.

The contract is ``schemas/moq1.app.schema.json``. A key left out of a config takes the value of
its template (``apps/templates/<id>/``; ``starter`` has no folder, its defaults are below).
Everything here is pure and offline: it reads files in the repo and the config, nothing else.

Where things are found: the repo root (``moq1.spec.find_root``) holds ``schemas/``, ``apps/`` and
the device specs. A generated app is written under ``<app root>/apps/<slug>``. The app root is
the repo root unless the environment variable ``MOQ1_APP_ROOT`` points elsewhere (tests use it
to generate into a temporary folder; the schema, templates and the white-label source are always
read from the repo).
"""

from __future__ import annotations

import copy
import json
import os
import re
import shutil
import unicodedata
from functools import lru_cache
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

from jsonschema import Draft202012Validator

from moq1.spec import find_root, list_devices

SCHEMA_ID = "moq1.app.v1"
MAX_BYTES = 64 * 1024
DEFAULT_BASE = "https://moq1.dev/playground/"
APP_ROOT_ENV = "MOQ1_APP_ROOT"

# The studio's module ids, in its fixed order (apps/playground/src/studio/state.ts: MODULE_IDS).
MODULE_IDS = (
    "hr",
    "steps",
    "sleep",
    "workouts",
    "history",
    "goals",
    "alerts",
    "integrations",
    "streak",
    "team",
    "checkin",
    "device",
    "zones",
    "clients",
    "minutes",
    "class",
    "routine",
    "weekly",
    "breathing",
    "consent",
    "sessions",
    "export",
)

# The studio's country table (apps/playground/src/studio/countries.ts): id -> (language, region).
# The language is one of the app's four (en, pt, es, fr); the region is a privacy region of
# apps/whitelabel-web/brand.schema.json.
COUNTRIES: dict[str, tuple[str, str]] = {
    "us": ("en", "us"),
    "us-ca": ("en", "us-ca"),
    "us-wa": ("en", "us-wa"),
    "gb": ("en", "uk"),
    "ca": ("en", "ca"),
    "au": ("en", "au"),
    "br": ("pt", "br"),
    "pt": ("pt", "eu"),
    "es": ("es", "eu"),
    "mx": ("es", "unknown"),
    "fr": ("fr", "eu"),
    "de": ("en", "eu"),
    "cn": ("en", "cn"),
}

# the app language (the web app's ?lang=) -> the key of a template's appName
NAME_KEYS = {"en": "en", "pt": "pt-BR", "es": "es", "fr": "fr"}

# the studio's modules -> the web app's module (apps/whitelabel-web/src/modules), or None when
# the generated app has no module for it (the app's banners already show battery, link and worn).
FEATURE_OF: dict[str, str | None] = {
    "hr": "live",
    "steps": "live",
    "goals": "live",
    "minutes": "live",
    "team": "live",
    "class": "live",
    "workouts": "workouts",
    "zones": "workouts",
    "clients": "workouts",
    "sleep": "sleep",
    "routine": "sleep",
    "history": "history",
    "streak": "history",
    "weekly": "history",
    "integrations": "integrations",
    "export": "integrations",
    "sessions": "integrations",
    "alerts": None,
    "device": None,
    "checkin": None,
    "breathing": None,
    "consent": None,
}
APP_FEATURES = ("live", "workouts", "sleep", "history", "integrations")
# studio modules the generated web app has as such; every other one is only in the studio preview
REAL_MODULES = ("hr", "workouts", "sleep", "history", "integrations", "export")

STARTER: dict[str, Any] = {
    "id": "starter",
    "title_en": "starter",
    "modules": ["hr", "steps", "sleep", "goals", "alerts"],
    "app_name": {
        "en": "my wellness app",
        "pt-BR": "meu app de bem-estar",
        "es": "mi app de bienestar",
        "fr": "mon app bien-être",
    },
    "devices": None,
    "samples": {},
    "minors": False,
    "style": {
        "theme": "clear",
        "brand": None,
        "accent": None,
        "background": "plain",
        "font": "inter",
        "corners": "rounded",
    },
    "max_hr": None,
}

# folders of apps/ that a generated app must never overwrite
PROTECTED = ("whitelabel-web", "playground", "shared", "templates")
# package.json scripts of the white-label app that only make sense for moq1.dev's hosted copy
SITE_SCRIPTS = ("build:site", "e2e:site")
_BASE_URL = re.compile(
    r"^https://[^\s/?#@]+(/[^\s#]*)?$|^http://(localhost|127\.0\.0\.1):[0-9]{1,5}(/[^\s#]*)?$"
)
_HEX = re.compile(r"^#[0-9a-f]{6}$")
_CONTROL = re.compile(r"[\x00-\x1f\x7f]")


class AppConfigError(Exception):
    """A config file or an argument cannot be used (unreadable, too big, not JSON, bad value)."""


def app_root() -> Path:
    """Where generated apps go: ``$MOQ1_APP_ROOT``, else the repo root."""
    env = os.environ.get(APP_ROOT_ENV)
    return Path(env).resolve() if env else find_root().resolve()


# ----------------------------------------------------------------------------- schema and load


def schema_path(root: Path | None = None) -> Path:
    return (root or find_root()) / "schemas" / "moq1.app.schema.json"


@lru_cache(maxsize=4)
def _schema(path: str) -> dict[str, Any]:
    try:
        return json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise AppConfigError(f"cannot read the config schema {path}: {e}") from e


def load_schema(root: Path | None = None) -> dict[str, Any]:
    return _schema(str(schema_path(root)))


def load(path: str | Path) -> dict[str, Any]:
    """Read a config file: UTF-8 JSON, a JSON object, at most 64 KB."""
    p = Path(path)
    try:
        size = p.stat().st_size
    except OSError as e:
        raise AppConfigError(f"{path}: {e.strerror or e}") from e
    if not p.is_file():
        raise AppConfigError(f"{path}: not a file")
    if size > MAX_BYTES:
        raise AppConfigError(f"{path}: {size} bytes is over the {MAX_BYTES // 1024} KB limit")
    try:
        text = p.read_bytes().decode("utf-8")
    except UnicodeDecodeError as e:
        raise AppConfigError(f"{path}: not UTF-8 text ({e.reason})") from e
    try:
        data = json.loads(text)
    except ValueError as e:
        raise AppConfigError(f"{path}: not valid JSON: {e}") from e
    if not isinstance(data, dict):
        raise AppConfigError(f"{path}: the top level must be a JSON object")
    return data


# ----------------------------------------------------------------------------- templates


@lru_cache(maxsize=64)
def _template(template_id: str, root: str) -> dict[str, Any]:
    if template_id == "starter":
        return STARTER
    folder = Path(root) / "apps" / "templates" / template_id
    try:
        t = json.loads((folder / "template.json").read_text(encoding="utf-8"))
        b = json.loads((folder / "brand.json").read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        raise AppConfigError(f"cannot read template {template_id!r}: {e}") from e

    def hex_or_none(value: Any) -> str | None:
        v = str(value or "").lower()
        return v if _HEX.match(v) else None

    colors = b.get("colors") or {}
    return {
        "id": template_id,
        "title_en": t["title"]["en"],
        "modules": list(t["modules"]),
        "app_name": dict(t["appName"]),
        "devices": list(t.get("devices", [])),
        "samples": dict(t.get("samples", {})),
        "minors": bool(t.get("minors", False)),
        "style": {
            "theme": b.get("theme", "clear"),
            "brand": hex_or_none(colors.get("primary")),
            "accent": hex_or_none(colors.get("accent")),
            "background": t.get("background", "plain"),
            "font": b.get("font", "inter"),
            "corners": b.get("corners", "rounded"),
        },
        "max_hr": (b.get("workout") or {}).get("maxHr"),
    }


def template_def(template_id: str, root: Path | None = None) -> dict[str, Any]:
    """The template's layout: modules, app names, devices, samples and its look."""
    # a copy: the loaded layout is cached, and a caller must not be able to change it for others
    return copy.deepcopy(_template(template_id, str((root or find_root()).resolve())))


def _ordered(modules: list[str]) -> list[str]:
    return [m for m in MODULE_IDS if m in modules]


# ----------------------------------------------------------------------------- validate


def _path_text(parts: Any) -> str:
    return ".".join(str(p) for p in parts) or "(file)"


MAX_ERROR_CHARS = 160


def _short(text: str) -> str:
    one_line = " ".join(text.split())
    return one_line if len(one_line) <= MAX_ERROR_CHARS else one_line[: MAX_ERROR_CHARS - 3] + "..."


def validate(config: Any, root: Path | None = None) -> list[str]:
    """Problems of a config as readable ``path: message`` lines. Empty means valid.

    Checks the schema (JSON Schema 2020-12) and that the device exists in the specs. That the
    template lists the device is not an error; see ``notes``.
    """
    root = root or find_root()
    validator = Draft202012Validator(load_schema(root))
    found = sorted(
        validator.iter_errors(config),
        key=lambda e: ([str(p) for p in e.absolute_path], e.message),
    )
    # a message may quote the value it rejects, which can be someone else's text: keep it short
    errors = [_short(f"{_path_text(e.absolute_path)}: {e.message}") for e in found]
    if not isinstance(config, dict):
        return errors
    name = config.get("name")
    if isinstance(name, str) and _CONTROL.search(name):
        errors.append("name: must not contain control characters")
    device = config.get("device")
    if isinstance(device, str) and not any(p.parent.name == device for p in list_devices(root)):
        known = ", ".join(sorted(p.parent.name for p in list_devices(root)))
        errors.append(f"device: unknown device id {device!r}; known: {known}")
    return errors


def notes(config: dict[str, Any], root: Path | None = None) -> list[str]:
    """Things that are allowed but worth knowing. Call it on a config that validates."""
    out: list[str] = []
    t = template_def(config["template"], root)
    if t["devices"] is not None and config["device"] not in t["devices"]:
        out.append(
            f"template {t['id']} does not list device {config['device']}: its sample recording "
            "and layout were made for " + ", ".join(t["devices"])
        )
    return out


# ----------------------------------------------------------------------------- resolve


def resolve(config: dict[str, Any], root: Path | None = None) -> dict[str, Any]:
    """The full config: every key left out takes the template's value, explicit values win.

    Extra keys: ``language`` (the app's language, ``en``, ``pt``, ``es`` or ``fr``, from the
    first country) and ``region`` (its privacy region, ``unknown`` without a country). The name
    is resolved in that language: empty or left out gives the template's app name. Call it on a
    config that validates.
    """
    t = template_def(config["template"], root)
    style_in = config.get("style") or {}
    style = {k: style_in.get(k, v) for k, v in t["style"].items()}
    countries = list(config.get("countries") or [])
    language, region = COUNTRIES[countries[0]] if countries else ("en", "unknown")
    name = str(config.get("name") or "").strip() or t["app_name"][NAME_KEYS[language]]
    # a given list keeps its order (it is the screen order); a left-out one takes the template's
    # modules in the studio's fixed order
    modules = list(config["modules"]) if "modules" in config else _ordered(t["modules"])
    return {
        "schema": SCHEMA_ID,
        "template": config["template"],
        "name": name,
        "modules": modules,
        "style": style,
        "device": config["device"],
        "countries": countries,
        "platform": config["platform"],
        "language": language,
        "region": region,
    }


def sample_for(resolved: dict[str, Any], device: str | None = None) -> dict[str, Any] | None:
    """The template's sample recording ``{recording, speed}`` for a device, or None (starter, or
    a device the template has no sample for)."""
    t = template_def(resolved["template"])
    sample = t["samples"].get(device or resolved["device"])
    return dict(sample) if sample else None


def preview_only(resolved: dict[str, Any]) -> list[str]:
    """Studio modules of this config that the generated web app does not have as such."""
    return [m for m in resolved["modules"] if m not in REAL_MODULES]


# ----------------------------------------------------------------------------- studio link


def check_base_url(base: str) -> str:
    """A base for the studio link: https, or http on localhost or 127.0.0.1 with a port."""
    if not isinstance(base, str) or not _BASE_URL.match(base):
        raise AppConfigError(
            "base_url must be an https URL, or http://localhost:<port> or http://127.0.0.1:<port>"
        )
    return base


def studio_link(config: dict[str, Any], base: str = DEFAULT_BASE) -> str:
    """The link that opens this config in the studio of /playground/.

    Every key is written, so the link does not depend on what the studio's defaults are: ``t``,
    ``m``, ``th``, ``brand``, ``accent``, ``bg``, ``font``, ``corners``, ``pf``, ``cc`` (when
    there are countries) and ``name`` (when the config has one). ``studio`` stays the bare first
    key. The device goes in the query as ``?device=``.
    """
    check_base_url(base)
    r = resolve(config)
    s = r["style"]
    pairs = [
        ("t", r["template"]),
        ("m", ".".join(r["modules"])),
        ("th", s["theme"]),
        ("brand", s["brand"][1:] if s["brand"] else "-"),
        ("accent", s["accent"][1:] if s["accent"] else "-"),
        ("bg", s["background"]),
        ("font", s["font"]),
        ("corners", s["corners"]),
        ("pf", r["platform"]),
    ]
    if r["countries"]:
        pairs.append(("cc", ".".join(r["countries"])))
    given = str(config.get("name") or "").strip()
    if given:
        pairs.append(("name", given))
    fragment = "&".join(["studio", *(f"{k}={quote_plus(v)}" for k, v in pairs)])
    base = base.split("#", 1)[0]
    sep = "&" if "?" in base else "?"
    return f"{base}{sep}device={quote_plus(r['device'])}#{fragment}"


# ----------------------------------------------------------------------------- brand.json


def to_brand(resolved: dict[str, Any], root: Path | None = None) -> dict[str, Any]:
    """A ``brand.json`` for the white-label web app (valid against its brand.schema.json)."""
    t = template_def(resolved["template"], root)
    s = resolved["style"]
    # the config's order is the screen order; two studio modules on one app feature: first wins
    features: list[str] = []
    for m in resolved["modules"]:
        f = FEATURE_OF.get(m)
        if f in APP_FEATURES and f not in features:
            features.append(f)
    features = features or ["live"]
    colors = {k: v for k, v in (("primary", s["brand"]), ("accent", s["accent"])) if v}
    brand: dict[str, Any] = {
        "$schema": "../brand.schema.json",
        "name": resolved["name"],
        # empty: brand text is never translated, and the app speaks the config's language
        # (the studio agent eval found an english tagline in a french app)
        "tagline": "",
        "logo": "logo.svg",
        "region": resolved["region"],
    }
    if colors:
        brand["colors"] = colors
    brand.update(
        {
            "theme": s["theme"],
            "corners": s["corners"],
            "font": s["font"],
            "background": s["background"],
            "features": features,
        }
    )
    if t["max_hr"] is not None:
        brand["workout"] = {"maxHr": t["max_hr"]}
    return brand


# ----------------------------------------------------------------------------- generate an app


def slug_of(config: dict[str, Any]) -> str:
    """Folder and package slug: the name as lowercase ascii letters, digits and dashes (at most
    40 characters), else the template id. A name that would hit a protected folder gets ``-app``."""
    given = str(config.get("name") or "")
    ascii_name = unicodedata.normalize("NFKD", given).encode("ascii", "ignore").decode()
    slug = re.sub(r"[^a-z0-9]+", "-", ascii_name.lower()).strip("-")[:40].strip("-")
    slug = slug or config["template"]
    return f"{slug}-app" if slug in PROTECTED else slug


def _ignore_top(names_here: set[str]):
    skip_top = {
        "dist",
        "test-results",
        "test-results-site",
        "e2e-site",
        "playwright.site.config.ts",
    }

    def ignore(directory: str, names: list[str]) -> set[str]:
        skipped = {n for n in names if n == "node_modules"}
        if directory in names_here:
            skipped |= {n for n in names if n in skip_top}
        return skipped

    return ignore


def install_line(rel: str, npm_major: int | None) -> str:
    """The install command to print for an app at ``rel``. The lock files are made with npm 10 and
    npm 11 refuses ``npm ci`` on them, so any other known major prints the npx form; an unknown
    version (``None``) and npm 10 print plain ``npm ci``."""
    if npm_major in (10, None):
        return f"npm --prefix {rel} ci"
    return f"npx --yes npm@10 ci --prefix {rel}"


def _readme(resolved: dict[str, Any], rel: str, only: list[str], npm_major: int | None) -> str:
    device, lang, region = resolved["device"], resolved["language"], resolved["region"]
    name = resolved["name"].replace("`", "'")
    preview = (
        "these studio modules are only in the studio preview and are not in this app: "
        + ", ".join(f"`{m}`" for m in only)
        + "."
        if only
        else "every module of the config is in this app."
    )
    return f"""# `{name}`

an app made in the MOQ1 studio from the `{resolved["template"]}` template, for `{device}`. it is
a copy of the white-label web app (`apps/whitelabel-web`) with its own `public/brand.json`; the
studio's choices are in [moq1.app.json](moq1.app.json).

## run it against the twin

```sh
uv run moq1 twin {device}
{install_line(rel, npm_major)}
npm --prefix {rel} run dev
```

then open `http://localhost:5173/?lang={lang}`.

## what is simulated

the twin is a simulator: every heart rate, step count and night of sleep you see is made up.
nothing in the device specs is verified on a real band yet, so the fields this app uses have a
confidence below `verified` (the app shows it for the ones that matter).

## connect a real device

in chrome or edge, press "connect real device" in the top bar: the app shows what it reads, then
the browser's own chooser opens. if the device does not connect, the app goes back to the twin by
itself. web bluetooth needs a secure page: `http://localhost:5173` is one, a plain `http://`
address on your network is not. on an android phone, forward the port over usb: open
`chrome://inspect/#devices` on the laptop, add the rule 5173 to localhost:5173, then open
`http://localhost:5173` in chrome on the phone (steps in `docs/agents/studio.md`). nothing in the
specs is verified on hardware yet.

{preview}

## before you store or send health data

the privacy region is `{region}`. read `docs/compliance/` or run `uv run moq1 compliance {region}`
before this app stores or sends anyone's health data. this app is a wellness app, not a medical
one, and the checklist is not legal advice.

## make it yours

- replace `public/logo.svg` with your own logo.
- change the look and the modules in `public/brand.json` (see `apps/whitelabel-web/README.md`).
- keep `moq1.app.json` in step: it is the file `moq1 app new --from` reads.
"""


def generate_web_app(
    config: dict[str, Any],
    *,
    root: Path,
    source: Path,
    out: Path,
    force: bool = False,
    npm_major: int | None = None,
) -> dict[str, Any]:
    """Copy the white-label web app to ``out`` and write the config's brand, ``moq1.app.json``
    and a README into it. ``config`` must validate. Returns a summary.

    ``npm_major`` is the local npm's major version (None: not known); it picks the install
    command the README prints (see ``install_line``).

    ``out`` must be ``<root>/apps/<name>``: the app's source imports the repo's shared code
    (design tokens, widgets, strings, the SDK) by relative paths that only work two levels
    below the repo root. Never writes into the repo's own apps (``PROTECTED``).
    """
    root, source, out = Path(root).resolve(), Path(source).resolve(), Path(out).resolve()
    if out.parent.name != "apps" or out.parent.parent != root:
        raise AppConfigError(
            f"{out}: an app must be at <repo>/apps/<name>, because it imports the repo's shared "
            "code (design tokens, widgets, strings, the SDK) by relative paths "
            f"(the repo root taken is: {root}; run this from the root of the clone)"
        )
    if out.name in PROTECTED or out == source:
        raise AppConfigError(f"{out}: this folder belongs to the repo ({', '.join(PROTECTED)})")
    if not (source / "package.json").is_file():
        raise AppConfigError(f"{source}: not the white-label app (no package.json)")
    kept_logo: bytes | None = None
    existing = out.exists() and (not out.is_dir() or any(out.iterdir()))
    if existing:
        if not out.is_dir():
            raise AppConfigError(f"{out}: exists and is not a folder")
        if not force:
            raise AppConfigError(f"{out}: not empty; use --force to rebuild an app made by moq1")
        if not (out / "moq1.app.json").is_file():
            raise AppConfigError(f"{out}: not an app made by moq1 (no moq1.app.json); not touched")
        mine = out / "public" / "logo.svg"
        kept_logo = None
        if mine.is_file() and not mine.is_symlink():
            theirs = source / "public" / "logo.svg"
            data = mine.read_bytes()
            if not theirs.is_file() or theirs.read_bytes() != data:
                kept_logo = data  # the builder's own logo survives a rebuild
        for child in out.iterdir():
            if child.name == "node_modules":
                continue  # keep the installed packages: a rebuild should not reinstall them
            if child.is_dir() and not child.is_symlink():
                shutil.rmtree(child)
            else:
                child.unlink()
    out.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(
        source, out, ignore=_ignore_top({str(source)}), dirs_exist_ok=True, symlinks=True
    )

    if kept_logo is not None:
        (out / "public").mkdir(parents=True, exist_ok=True)
        (out / "public" / "logo.svg").write_bytes(kept_logo)

    resolved = resolve(config)
    brand = to_brand(resolved)
    only = preview_only(resolved)
    rel = f"apps/{out.name}"
    package = f"@moq1/app-{slug_of(config)}"
    _write_json(out / "public" / "brand.json", brand)
    _write_json(out / "moq1.app.json", config)
    (out / "README.md").write_text(_readme(resolved, rel, only, npm_major), encoding="utf-8")
    pkg = json.loads((out / "package.json").read_text(encoding="utf-8"))
    pkg["name"] = package
    # the hosted-site scripts build into the repo's site/ folder (moq1.dev's own copy) and test it
    # with e2e-site/, which is not copied: a generated app must never write there
    scripts = pkg.get("scripts", {})
    for name in SITE_SCRIPTS:
        scripts.pop(name, None)
    _write_json(out / "package.json", pkg)
    lock_path = out / "package-lock.json"
    if lock_path.is_file():
        lock = json.loads(lock_path.read_text(encoding="utf-8"))
        lock["name"] = package
        lock.setdefault("packages", {}).setdefault("", {})["name"] = package
        _write_json(lock_path, lock)
    return {
        "out": str(out),
        "slug": out.name,
        "package": package,
        "brand": brand,
        "preview_only": only,
        "language": resolved["language"],
    }


def _write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


__all__ = [
    "APP_ROOT_ENV",
    "AppConfigError",
    "DEFAULT_BASE",
    "app_root",
    "check_base_url",
    "generate_web_app",
    "install_line",
    "load",
    "load_schema",
    "notes",
    "preview_only",
    "resolve",
    "sample_for",
    "slug_of",
    "studio_link",
    "template_def",
    "to_brand",
    "validate",
]
