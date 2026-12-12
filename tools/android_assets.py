"""Data files of the white-label android app that come from the repo's own sources.

The app (``apps/whitelabel-android``) resolves the studio's ``moq1.app.json`` in kotlin with the
same rules as ``twin/appconfig.py``. It must not carry hand-copied tables, so the tables are
generated here and a test (``tests/test_whitelabel_android.py``) fails when a file is stale:

- ``assets/templates.json``: ``appconfig.template_def`` of every template (and ``starter``);
- ``assets/rules.json``: the resolution tables of ``appconfig`` (modules, countries, features),
  plus the units rule;
- ``src/test/resources/resolve-cases.json``: configs with what ``appconfig`` makes of them, for the
  kotlin resolver's unit test;
- ``Tokens.kt``: the design tokens of ``design/generated/tokens.json`` as plain constants.

Write them with ``uv run python tools/android_assets.py`` (``--check`` only compares).
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from moq1 import appconfig

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "apps" / "whitelabel-android" / "app" / "src" / "main"
TOKENS_JSON = ROOT / "design" / "generated" / "tokens.json"

# the studio countries whose people read distances in miles (an app decision, see the app's README)
IMPERIAL_COUNTRIES = ("us", "us-ca", "us-wa")

# the design theme tokens the app carries; each is read as ``<THEME>_<NAME>``
THEMES = ("clear", "night", "friendly")


def template_ids(root: Path = ROOT) -> list[str]:
    folders = sorted(p.name for p in (root / "apps" / "templates").iterdir() if p.is_dir())
    return ["starter", *folders]


def build_templates(root: Path = ROOT) -> dict:
    return {t: appconfig.template_def(t, root) for t in template_ids(root)}


WEB_ONLY_FEATURES = ("today",)


def build_rules() -> dict:
    return {
        "module_ids": list(appconfig.MODULE_IDS),
        "countries": {k: list(v) for k, v in appconfig.COUNTRIES.items()},
        "name_keys": dict(appconfig.NAME_KEYS),
        "feature_of": dict(appconfig.FEATURE_OF),
        # the android app's today home is its start screen, not a feature tab: kept out of its rules
        "app_features": [f for f in appconfig.APP_FEATURES if f not in WEB_ONLY_FEATURES],
        "imperial_countries": list(IMPERIAL_COUNTRIES),
    }


def build_resolve_cases(root: Path = ROOT) -> list[dict]:
    """Configs with what ``resolve`` and ``to_brand`` make of them: the kotlin resolver must give
    the same (its unit test reads this file). Every template, with a few variations each."""
    variations: list[dict] = [
        {},
        {"countries": ["br"]},
        {"countries": ["us-ca", "fr"]},
        {"countries": ["mx"], "name": "  my own name "},
        {"style": {"brand": "#112233", "accent": None, "corners": "round", "font": "mono"}},
        {"modules": ["export", "sleep", "hr", "steps"], "style": {"theme": "friendly"}},
        {"modules": []},
    ]
    cases = []
    for template in template_ids(root):
        for extra in variations:
            config = {
                "schema": appconfig.SCHEMA_ID,
                "template": template,
                "device": "band-qc-01",
                "platform": "android",
                **extra,
            }
            r = appconfig.resolve(config, root)
            b = appconfig.to_brand(r, root)
            cases.append(
                {
                    "config": config,
                    "expected": {
                        "name": r["name"],
                        "modules": r["modules"],
                        "features": [f for f in b["features"] if f not in WEB_ONLY_FEATURES],
                        "style": r["style"],
                        "device": r["device"],
                        "countries": r["countries"],
                        "language": r["language"],
                        "region": r["region"],
                        "maxHr": b.get("workout", {}).get("maxHr"),
                        "units": "imperial"
                        if r["countries"] and r["countries"][0] in IMPERIAL_COUNTRIES
                        else "metric",
                    },
                }
            )
    return cases


def _kt_name(theme: str, token: str) -> str:
    return f"{theme}_{token}".upper().replace(".", "_").replace("-", "_")


def _px(value: str) -> int:
    if value.endswith("rem"):
        return round(float(value[:-3]) * 16)
    if value.endswith("px"):
        return int(float(value[:-2]))
    raise ValueError(f"unexpected dimension {value!r}")


def token_constants(tokens: dict | None = None) -> dict[str, str | int]:
    """Constant name -> value: colours as ``#rrggbb`` text, radii, font sizes and spaces as ints
    (dp or sp). A theme without its own radius uses the ``clear`` one, as the css does."""
    data = tokens or json.loads(TOKENS_JSON.read_text(encoding="utf-8"))
    out: dict[str, str | int] = {}
    for tok in data["tokens"]:
        name, values = tok["name"], tok["values"]
        if name.startswith("color."):
            for theme in THEMES:
                out[_kt_name(theme, name)] = values[theme]
        elif name.startswith("radius.") and name != "radius.pill":
            for theme in THEMES:
                out[_kt_name(theme, name)] = _px(values.get(theme, values["clear"]))
        elif name.startswith(("font.size.", "space.")):
            out[_kt_name("base", name)] = _px(values["clear"])
    return out


def build_tokens_kt(tokens: dict | None = None) -> str:
    lines = [
        "package dev.moq1.whitelabel.theme",
        "",
        "// generated by tools/android_assets.py from design/generated/tokens.json:",
        "// do not edit by hand.",
        "// colours are #rrggbb text, the other values are dp (radius, space) or sp (font size).",
        "object Tokens {",
    ]
    for name, value in token_constants(tokens).items():
        text = f'"{value}"' if isinstance(value, str) else str(value)
        lines.append(f"    const val {name} = {text}")
    lines += ["}", ""]
    return "\n".join(lines)


def _json(data: dict | list) -> str:
    return json.dumps(data, indent=2, ensure_ascii=False, sort_keys=True) + "\n"


def outputs(root: Path = ROOT) -> dict[Path, str]:
    return {
        APP.parent / "test" / "resources" / "resolve-cases.json": _json(build_resolve_cases(root)),
        APP / "assets" / "templates.json": _json(build_templates(root)),
        APP / "assets" / "rules.json": _json(build_rules()),
        APP / "kotlin" / "dev" / "moq1" / "whitelabel" / "theme" / "Tokens.kt": build_tokens_kt(),
    }


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--check", action="store_true", help="only compare with the files on disk")
    args = p.parse_args(argv)
    stale = 0
    for path, text in outputs().items():
        current = path.read_text(encoding="utf-8") if path.is_file() else None
        if current == text:
            continue
        if args.check:
            print(f"stale: {path.relative_to(ROOT)}", file=sys.stderr)
            stale += 1
        else:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text, encoding="utf-8")
            print(f"wrote {path.relative_to(ROOT)}")
    return 1 if stale else 0


if __name__ == "__main__":
    sys.exit(main())
