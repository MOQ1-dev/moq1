"""The white-label android app (apps/whitelabel-android) must not drift from the repo's truth.

Generated data (templates, resolution rules, design tokens, resolver cases) must be fresh; protocol
values (uuids, capabilities) come from the Kotlin SDK and are not written out in the app; the
strings must be complete in four languages and in the house style; the three files the app
generator rewrites must be where it expects them; and no vendor files, blood topics or issue keys
may be in the folder.
"""

from __future__ import annotations

import importlib.util
import json
import re
import sys
from pathlib import Path

import pytest
import yaml

from moq1 import appconfig
from moq1.spec import load_device

ROOT = Path(__file__).resolve().parent.parent
APP_DIR = ROOT / "apps" / "whitelabel-android"
MAIN = APP_DIR / "app" / "src" / "main"
KOTLIN = MAIN / "kotlin" / "dev" / "moq1" / "whitelabel"

_spec = importlib.util.spec_from_file_location(
    "android_assets", ROOT / "tools" / "android_assets.py"
)
assets = importlib.util.module_from_spec(_spec)
sys.modules["android_assets"] = assets
_spec.loader.exec_module(assets)

CONST = re.compile(r"^\s*const val ([A-Z0-9_]+) = (.+?)\s*$", re.MULTILINE)


def _consts(path: Path) -> dict[str, str]:
    return {n: v.strip('"') for n, v in CONST.findall(path.read_text(encoding="utf-8"))}


# ----------------------------------------------------------------------------- generated data


@pytest.mark.parametrize("path", sorted(assets.outputs()), ids=lambda p: p.name)
def test_generated_files_are_fresh(path: Path):
    expected = assets.outputs()[path]
    assert path.is_file(), f"missing {path}: run uv run python tools/android_assets.py"
    assert path.read_text(encoding="utf-8") == expected, (
        f"{path.name} is stale: run uv run python tools/android_assets.py"
    )


def test_templates_asset_equals_template_def_for_every_template():
    shipped = json.loads((MAIN / "assets" / "templates.json").read_text(encoding="utf-8"))
    on_disk = {p.name for p in (ROOT / "apps" / "templates").iterdir() if p.is_dir()}
    assert set(shipped) == {"starter", *on_disk}
    for template_id, definition in shipped.items():
        assert definition == appconfig.template_def(template_id), template_id


def test_rules_asset_equals_the_resolver_tables():
    rules = json.loads((MAIN / "assets" / "rules.json").read_text(encoding="utf-8"))
    assert rules["module_ids"] == list(appconfig.MODULE_IDS)
    assert rules["countries"] == {k: list(v) for k, v in appconfig.COUNTRIES.items()}
    assert rules["feature_of"] == appconfig.FEATURE_OF
    # today is the android start screen, not a feature tab
    assert rules["app_features"] == [
        f for f in appconfig.APP_FEATURES if f not in assets.WEB_ONLY_FEATURES
    ]
    assert rules["name_keys"] == appconfig.NAME_KEYS
    # a decision of the app: miles for these studio countries
    assert rules["imperial_countries"] == ["us", "us-ca", "us-wa"]


def test_capabilities_come_from_the_sdk_not_from_an_asset():
    assert not (MAIN / "assets" / "capabilities.json").exists()
    text = (KOTLIN / "config" / "Capabilities.kt").read_text(encoding="utf-8")
    assert "Moq1Sdk.capabilities" in text


def test_resolver_cases_cover_every_template():
    cases = json.loads(
        (APP_DIR / "app" / "src" / "test" / "resources" / "resolve-cases.json").read_text()
    )
    assert {c["config"]["template"] for c in cases} == set(assets.template_ids())
    assert len(cases) >= 30


def test_default_config_is_a_valid_studio_config():
    cfg = appconfig.load(MAIN / "assets" / "moq1.app.json")
    assert appconfig.validate(cfg) == []
    assert cfg["platform"] == "android"
    assert cfg["device"] == "band-qc-01"


# ----------------------------------------------------------------------------- design tokens


def test_tokens_kt_matches_the_token_file():
    data = json.loads((ROOT / "design" / "generated" / "tokens.json").read_text())
    kt = _consts(KOTLIN / "theme" / "Tokens.kt")
    by_name = {t["name"]: t["values"] for t in data["tokens"]}
    checked = 0
    for name, values in by_name.items():
        if name.startswith("color."):
            for theme in ("clear", "night", "friendly"):
                key = f"{theme}_{name}".upper().replace(".", "_").replace("-", "_")
                assert kt[key] == values[theme], key
                checked += 1
        elif name in ("radius.sm", "radius.md", "radius.lg"):
            for theme in ("clear", "night", "friendly"):
                key = f"{theme}_{name}".upper().replace(".", "_")
                px = values.get(theme, values["clear"])
                assert int(kt[key]) == int(px.removesuffix("px")), key
                checked += 1
    assert checked > 60
    assert int(kt["BASE_FONT_SIZE_MD"]) == 16  # 1rem
    assert int(kt["BASE_SPACE_4"]) == 16


# ----------------------------------------------------------------------------- spec facts


UUID_LITERAL = re.compile(
    r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
)
# the one uuid the app may spell out: the bluetooth standard's notification descriptor, which no
# spec lists (every other uuid comes from the SDK)
STANDARD_UUIDS = {"00002902-0000-1000-8000-00805f9b34fb"}


def test_the_app_has_no_uuid_of_its_own_beyond_the_bluetooth_standard_descriptor():
    found = {
        (p.name, m.lower())
        for p in KOTLIN.rglob("*.kt")
        for m in UUID_LITERAL.findall(p.read_text(encoding="utf-8"))
    }
    assert {u for _, u in found} <= STANDARD_UUIDS, found


def test_the_app_includes_the_kotlin_sdk_from_the_path_the_generator_keeps():
    settings = (APP_DIR / "settings.gradle.kts").read_text(encoding="utf-8")
    assert 'includeBuild("../../sdk/kotlin")' in settings
    gradle = (APP_DIR / "app" / "build.gradle.kts").read_text(encoding="utf-8")
    assert 'implementation("dev.moq1:sdk")' in gradle
    assert (ROOT / "sdk" / "kotlin" / "settings.gradle.kts").is_file()


def test_the_scan_service_and_notify_characteristics_are_the_ones_the_sdk_derives_from_the_spec():
    # LinkSpec.kt asks the SDK; this is the same rule written against the merged spec, so the
    # kotlin side is checked by SdkDeviceClientTest and this side by the spec
    spec = load_device("band-qc-01")
    framing = spec["framings"][spec["default_framing"]]
    scan_service = framing["write"].split(".")[0]
    assert any(s["name"] == scan_service for s in spec["gatt"]["services"])
    roles = [c["role"] for s in spec["gatt"]["services"] for c in s["characteristics"]]
    assert roles.count("notify") >= 2
    text = (KOTLIN / "device" / "LinkSpec.kt").read_text(encoding="utf-8")
    assert "Moq1Sdk.scanFilter" in text and 'it.role == "notify"' in text


def test_the_twin_addresses_are_the_documented_ones():
    text = (KOTLIN / "device" / "TwinSocketLink.kt").read_text(encoding="utf-8")
    assert '"ws://127.0.0.1:4242/ble", "ws://10.0.2.2:4242/ble"' in text
    doc = (ROOT / "twin" / "transports" / "README.md").read_text(encoding="utf-8")
    assert "127.0.0.1:4242" in doc and '"op": "subscribe"' in doc


def test_platform_has_no_identify_rules_so_the_app_uses_the_config_device():
    # the app identifies band vs ring by the config's device id; if the spec gains identify
    # rules, the app should use them (and this test says so)
    for device in ("band-qc-01", "ring-qc-01"):
        assert "identify" not in load_device(device)
    platform = yaml.safe_load((ROOT / "platforms" / "qc-wireless" / "platform.yaml").read_text())
    assert "identify" not in platform


# ----------------------------------------------------------------------------- features


def test_feature_needs_match_the_web_modules_and_known_capabilities():
    caps_file = yaml.safe_load((ROOT / "twin" / "sdkgen" / "capabilities.yaml").read_text())
    known = set(caps_file["capabilities"])
    text = (KOTLIN / "config" / "Capabilities.kt").read_text(encoding="utf-8")
    needs = {
        feature: re.findall(r'"([a-z_]+)"', body)
        for feature, body in re.findall(r'"(\w+)" to (?:listOf\(([^)]*)\)|emptyList\(\))', text)
        or []
    }
    # emptyList() entries have no body: read them separately
    for feature in re.findall(r'"(\w+)" to emptyList\(\)', text):
        needs[feature] = []
    web_dir = ROOT / "apps" / "whitelabel-web" / "src" / "modules"
    web: dict[str, list[str]] = {}
    for index in web_dir.glob("*/index.ts"):
        src = index.read_text(encoding="utf-8")
        ident = re.search(r'^\s*id: "(\w+)"', src, re.MULTILINE)
        req = re.search(r"requires: \[([^\]]*)\]", src)
        if ident and req and ident.group(1) not in assets.WEB_ONLY_FEATURES:
            web[ident.group(1)] = re.findall(r'"([a-z_]+)"', req.group(1))
    assert web, "web modules not found"
    assert needs == web
    used = set(
        re.findall(
            r'caps\.(?:has|unverified)\("([a-z_]+)"\)',
            "".join(p.read_text(encoding="utf-8") for p in KOTLIN.rglob("*.kt")),
        )
    )
    used |= {c for caps in needs.values() for c in caps}
    assert used <= known, used - known
    assert set(appconfig.APP_FEATURES) - set(assets.WEB_ONLY_FEATURES) == set(needs)


# ----------------------------------------------------------------------------- strings

LOCALES = {
    "en": MAIN / "res" / "values" / "strings.xml",
    "pt-BR": MAIN / "res" / "values-pt-rBR" / "strings.xml",
    "es": MAIN / "res" / "values-es" / "strings.xml",
    "fr": MAIN / "res" / "values-fr" / "strings.xml",
}
# words that keep capitals in the house style: the project name, acronyms
# (VFC is HRV in pt-BR, es and fr)
CAPITAL_OK = {"MOQ1", "HR", "HRV", "SpO2", "BLE", "REM", "JSON", "SDK", "UI", "USB", "VFC"}
PLACEHOLDER = re.compile(r"%(\d)\$[sd]")


STRING = re.compile(r'<string name="([a-z0-9_]+)"[^>]*>(.*?)</string>')


def _strings(path: Path) -> dict[str, str]:
    """name -> text of a strings file (one string per line, as in the app's files)."""
    return dict(STRING.findall(path.read_text(encoding="utf-8")))


def test_every_locale_has_every_string_with_the_same_placeholders():
    en = _strings(LOCALES["en"])
    assert len(en) > 60
    for locale, path in LOCALES.items():
        got = _strings(path)
        assert set(got) == set(en), (locale, set(en) ^ set(got))
        for key, text in got.items():
            assert sorted(PLACEHOLDER.findall(text)) == sorted(PLACEHOLDER.findall(en[key])), (
                locale,
                key,
            )
            assert text.strip(), (locale, key)


def test_strings_are_lowercase_house_style_in_every_language():
    for locale, path in LOCALES.items():
        for key, text in _strings(path).items():
            for word in re.findall(r"[A-Za-zÀ-ÿ0-9]+", PLACEHOLDER.sub("", text)):
                if any(ch.isupper() for ch in word):
                    assert word in CAPITAL_OK, (locale, key, word)


def test_translations_differ_from_english_where_they_should():
    en = _strings(LOCALES["en"])
    for locale in ("pt-BR", "es", "fr"):
        got = _strings(LOCALES[locale])
        same = [k for k in en if got[k] == en[k] and len(en[k]) > 12]
        assert same == [], (locale, same)


# ----------------------------------------------------------------------------- generator contract


def test_the_three_files_the_generator_rewrites_are_where_it_expects():
    assert set(_strings(MAIN / "res" / "values" / "brand.xml")) == {"app_name"}
    props = (APP_DIR / "gradle.properties").read_text()
    assert re.search(r"^moq1\.applicationId=[a-z0-9_.]+$", props, re.MULTILINE)
    gradle = (APP_DIR / "app" / "build.gradle.kts").read_text()
    assert 'gradleProperty("moq1.applicationId")' in gradle
    assert (MAIN / "assets" / "moq1.app.json").is_file()
    # nothing else of the app names the config's app or id
    kotlin = "".join(p.read_text() for p in KOTLIN.rglob("*.kt"))
    assert "R.string.app_name" not in kotlin


def test_app_name_is_not_in_the_translated_files():
    for locale in ("en", "pt-BR", "es", "fr"):
        assert "app_name" not in _strings(LOCALES[locale])


# ----------------------------------------------------------------------------- permissions


def test_the_manifest_asks_only_for_what_the_app_uses_and_the_readme_lists_it():
    manifest = (MAIN / "AndroidManifest.xml").read_text(encoding="utf-8")
    asked = set(
        re.findall(r'<uses-permission[^>]*android:name="android\.permission\.([A-Z_]+)"', manifest)
    )
    assert asked == {"BLUETOOTH_SCAN", "BLUETOOTH_CONNECT", "POST_NOTIFICATIONS", "INTERNET"}
    # no location, contacts, calls or messages, and no background service
    for banned in ("LOCATION", "CONTACTS", "SMS", "CALL", "FOREGROUND_SERVICE", "<service"):
        assert banned not in manifest, banned
    readme = (APP_DIR / "README.md").read_text(encoding="utf-8")
    for name in asked:
        assert name in readme, name
    # the notification permission is asked in one place: when the user switches notifications on
    activity = (KOTLIN / "MainActivity.kt").read_text(encoding="utf-8")
    assert (
        activity.count("POST_NOTIFICATIONS") == 1
    )  # the one request (the check is in AlertNotifier)
    assert "notificationPermission.launch" in activity
    on_create = activity.split("override fun onCreate", 1)[1].split(
        "private fun exportReadings", 1
    )[0]
    assert "notificationPermission.launch" not in on_create


# ----------------------------------------------------------------------------- emulator check


@pytest.fixture(scope="module")
def check():
    path = APP_DIR / "emulator_check.py"
    spec = importlib.util.spec_from_file_location("whitelabel_emulator_check", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_emulator_check_setup_errors(check, monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(check.shutil, "which", lambda name: None)
    assert check.main(["--json"]) == 2
    assert "adb not found" in json.loads(capsys.readouterr().out)["error"]
    monkeypatch.undo()
    monkeypatch.setattr(check, "check_emulator", lambda: None)
    assert check.main(["--apk", str(tmp_path / "none.apk")]) == 2
    assert "assembleDebug" in capsys.readouterr().err


def test_emulator_check_reads_logcat_lines_with_a_padded_tag(check, monkeypatch):
    # logcat pads a short tag to 8 characters, so "MOQ1App" is followed by a space before the colon
    raw = (
        "--------- beginning of main\n"
        "12-11 00:40:32.736  3638  3638 I MOQ1App : connected source=REAL_DEVICE simulated=false\n"
        "12-11 00:40:32.818  3638  3638 I MOQ1App : heart_rate bpm=72\n"
        "12-11 00:40:33.000  3638  3638 I Other   : not ours\n"
    )
    monkeypatch.setattr(check, "adb", lambda *args, **kw: raw)
    assert check.app_lines() == [
        "connected source=REAL_DEVICE simulated=false",
        "heart_rate bpm=72",
    ]


def test_emulator_check_reads_the_log_lines_the_app_writes(check):
    source = (KOTLIN / "AppViewModel.kt").read_text(encoding="utf-8")
    assert 'const val TAG = "MOQ1App"' in source and check.TAG == "MOQ1App"
    assert 'log("heart_rate bpm=$bpm")' in source
    assert (
        'log("connected source=${c.state.value.source} '
        'simulated=${c.readings.value.simulated}$named")' in source
    )
    assert check.PACKAGE == "dev.moq1.whitelabel"
    # a real target adds the device name after the simulated flag: the check still reads the line
    m = check.CONNECTED.search("connected source=REAL_DEVICE simulated=false name=ring-qc-01")
    assert m and m.group("simulated") == "false"
    m = check.HEART.search("heart_rate bpm=128")
    assert m and m.group("bpm") == "128"


# ----------------------------------------------------------------------------- rules of the repo


def _app_files():
    skip = {"build", ".gradle", ".kotlin", "__pycache__"}
    return [
        p
        for p in APP_DIR.rglob("*")
        if p.is_file() and not (set(p.relative_to(APP_DIR).parts) & skip)
    ]


def test_no_binaries_or_vendor_files_in_the_app_folder():
    banned = {".jar", ".aar", ".zip", ".bin", ".pdf", ".ttf", ".otf", ".woff", ".woff2", ".png"}
    assert [p for p in _app_files() if p.suffix.lower() in banned] == []
    assert not (APP_DIR / "gradlew").exists()


def test_no_issue_keys_and_medical_measures_off_by_default_in_the_app():
    for p in _app_files():
        text = p.read_text(encoding="utf-8", errors="ignore")
        assert not re.search(r"MOQ1-\d+", text), p
    # data policy (2026-12-12): medical estimates may be named, but an app starts with them off
    config = next(p for p in _app_files() if p.name == "AppConfig.kt")
    assert "val medicalMeasures: Boolean = false" in config.read_text(encoding="utf-8")


def test_all_device_talk_is_behind_the_link_and_client_interfaces():
    # the screens and the view model never see bytes or uuids
    for name in ("AppViewModel.kt", "ui/Screens.kt", "MainActivity.kt"):
        text = (KOTLIN / name).read_text(encoding="utf-8")
        assert "UUID" not in text and "ByteArray" not in text, name
    factory = (KOTLIN / "device" / "DeviceClientFactory.kt").read_text(encoding="utf-8")
    # a link gets the protocol client; the simulated demo is only for no link at all
    assert "SdkDeviceClient" in factory and "DemoValues" in factory and "simulated" in factory
    client = (KOTLIN / "device" / "SdkDeviceClient.kt").read_text(encoding="utf-8")
    assert "simulated = false" in client and "Moq1Sdk.codec" in client
