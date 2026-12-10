"""``moq1 app new --platform android``: the generated android project, the gradle wrapper, the
CLI's steps and ``--json`` shape. No real gradle runs: a fake one is a tiny shell script."""

from __future__ import annotations

import json
import re
import stat
from pathlib import Path

import pytest
from conftest import ROOT

from moq1 import appcli, appconfig
from moq1.appconfig import AppConfigError
from moq1.cli import main

SOURCE = ROOT / "apps" / "whitelabel-android"
GYM = ROOT / "examples" / "studio" / "gym.moq1.app.json"
FAKE_GRADLE = """#!/bin/sh
echo "$@" >> "{log}"
mkdir -p gradle/wrapper
echo "#!/bin/sh" > gradlew
echo "@echo off" > gradlew.bat
echo "fake jar" > gradle/wrapper/gradle-wrapper.jar
echo "distributionUrl=fake" > gradle/wrapper/gradle-wrapper.properties
{tail}
"""


def cfg(**over):
    base = {
        "schema": "moq1.app.v1",
        "template": "gym",
        "device": "band-qc-01",
        "platform": "android",
    }
    return {**base, **over}


def make_root(tmp_path: Path) -> Path:
    (tmp_path / "apps").mkdir()
    return tmp_path


def fake_gradle(tmp_path: Path, tail: str = "exit 0") -> tuple[str, Path]:
    log = tmp_path / "gradle-calls.txt"
    script = tmp_path / "bin" / "gradle"
    script.parent.mkdir(exist_ok=True)
    script.write_text(FAKE_GRADLE.format(log=log, tail=tail), encoding="utf-8")
    script.chmod(script.stat().st_mode | stat.S_IEXEC)
    return str(script), log


@pytest.fixture
def no_gradle(monkeypatch):
    monkeypatch.setattr(appconfig.shutil, "which", lambda name: None)


def gen(tmp_path, config=None, *, name="peak-club", gradle=None, force=False):
    root = make_root(tmp_path) if not (tmp_path / "apps").exists() else tmp_path
    out = root / "apps" / name
    summary = appconfig.generate_android_app(
        config or appconfig.load(GYM) | {"platform": "android"},
        root=root,
        source=SOURCE,
        out=out,
        force=force,
        gradle=gradle,
    )
    return root, out, summary


def files(base: Path) -> set[str]:
    return {p.relative_to(base).as_posix() for p in base.rglob("*") if p.is_file()}


# --- the three places


def test_the_three_places_are_written(tmp_path, no_gradle):
    config = appconfig.load(GYM) | {"platform": "android"}
    _, out, summary = gen(tmp_path, config)
    assert summary["application_id"] == "dev.moq1.app.peak_club"
    props = (out / "gradle.properties").read_text("utf-8")
    assert "moq1.applicationId=dev.moq1.app.peak_club\n" in props
    assert props.count("moq1.applicationId=") == 1 and "dev.moq1.whitelabel" not in props
    # the other lines of the template are kept as they were
    template_props = (SOURCE / "gradle.properties").read_text("utf-8")
    assert [x for x in props.splitlines() if not x.startswith("moq1.")] == [
        x for x in template_props.splitlines() if not x.startswith("moq1.")
    ]
    brand = (out / "app/src/main/res/values/brand.xml").read_text("utf-8")
    assert ">peak club</string>" in brand and 'translatable="false"' in brand
    asset = json.loads((out / "app/src/main/assets/moq1.app.json").read_text("utf-8"))
    assert asset == config
    assert json.loads((out / "moq1.app.json").read_text("utf-8")) == config


def test_the_template_is_not_changed(tmp_path, no_gradle):
    before = (SOURCE / "gradle.properties").read_text("utf-8")
    gen(tmp_path)
    assert (SOURCE / "gradle.properties").read_text("utf-8") == before
    assert not (SOURCE / "moq1.app.json").exists()
    assert not (SOURCE / "gradle" / "wrapper").exists()


@pytest.mark.parametrize(
    "text, body",
    [
        ("plain", "plain"),
        ("it's", "it\\'s"),
        ('say "hi"', 'say \\"hi\\"'),
        ("@home", "\\@home"),
        ("?what", "\\?what"),
        ("a@b ? c", "a@b ? c"),
        ("fish & chips", "fish &amp; chips"),
        ("a < b > c", "a &lt; b &gt; c"),
        ("back\\slash", "back\\\\slash"),
        ("café 中文", "café 中文"),
    ],
)
def test_android_string_escaping(text, body):
    assert appconfig.android_string(text) == body


def test_a_hostile_name_gives_well_formed_xml(tmp_path, no_gradle):
    # parses a file this test just generated from its own string: no outside input
    import xml.etree.ElementTree as ET

    name = "<b>&'\"@?x</b>"
    _, out, _ = gen(tmp_path, appconfig.load(GYM) | {"platform": "android", "name": name})
    tree = ET.parse(out / "app/src/main/res/values/brand.xml")
    strings = tree.getroot().findall("string")
    assert [s.get("name") for s in strings] == ["app_name"]
    # xml-decoded, the body is the aapt-escaped name: quotes and a leading ?/@ escaped
    assert strings[0].text == appconfig.android_string(name).replace("&amp;", "&").replace(
        "&lt;", "<"
    ).replace("&gt;", ">")


@pytest.mark.parametrize(
    "name, template, app_id",
    [
        ("peak club", "gym", "dev.moq1.app.peak_club"),
        ("  Café Del Mar!! ", "calm", "dev.moq1.app.cafe_del_mar"),
        ("", "sleep", "dev.moq1.app.sleep"),
        ("中文", "team", "dev.moq1.app.team"),
        ("7 days", "gym", "dev.moq1.app.a7_days"),
        ("class", "gym", "dev.moq1.app.class_app"),
        ("shared", "gym", "dev.moq1.app.shared_app"),
        ("whitelabel android", "gym", "dev.moq1.app.whitelabel_android_app"),
        ("my android", "gym", "dev.moq1.app.my_android"),
        ("whitelabel-android", "gym", "dev.moq1.app.whitelabel_android_app"),
        ("a" * 60, "gym", "dev.moq1.app." + "a" * 40),
    ],
)
def test_application_id_rules(name, template, app_id):
    config = cfg(template=template, **({"name": name} if name else {}))
    got = appconfig.android_application_id(config)
    assert got == app_id
    assert re.fullmatch(r"dev\.moq1\.app\.[a-z][a-z0-9_]*", got)


# --- layout and safety


def test_the_file_list_is_the_templates_minus_skips_plus_generated(tmp_path, no_gradle):
    _, out, _ = gen(tmp_path)
    template = set(appconfig.android_template_files(SOURCE))
    assert template  # the template has files
    generated = {
        "moq1.app.json",
        ".gitignore",
        "gradle/wrapper/gradle-wrapper.properties",
    }
    assert files(out) == template | generated
    # skipped on purpose
    assert "emulator_check.py" not in files(out)
    assert not {f for f in files(out) if "/build/" in f or ".gradle/" in f or f.endswith(".iml")}


def test_the_skip_list_is_applied_to_a_template_with_build_output(tmp_path, no_gradle):
    src = tmp_path / "template"
    for rel in (
        "settings.gradle.kts",
        "gradle.properties",
        "app/build.gradle.kts",
        "app/src/main/res/values/brand.xml",
        "app/src/main/assets/moq1.app.json",
        "app/build/outputs/x.apk",
        "build/y.txt",
        ".gradle/z",
        ".kotlin/k",
        ".idea/i",
        "local.properties",
        "x.iml",
        "gradlew",
        "gradle/wrapper/gradle-wrapper.jar",
    ):
        p = src / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text("moq1.applicationId=x\n" if rel == "gradle.properties" else "x", "utf-8")
    root = tmp_path / "r"
    (root / "apps").mkdir(parents=True)
    out = root / "apps" / "t"
    appconfig.generate_android_app(
        appconfig.load(GYM) | {"platform": "android"}, root=root, source=src, out=out
    )
    assert files(out) == {
        "settings.gradle.kts",
        "gradle.properties",
        "app/build.gradle.kts",
        "app/src/main/res/values/brand.xml",
        "app/src/main/assets/moq1.app.json",
        "moq1.app.json",
        ".gitignore",
        "README.md",
        "gradle/wrapper/gradle-wrapper.properties",
    }


def test_the_readme_is_lowercase_wellness_and_names_the_essentials(tmp_path, no_gradle):
    _, out, _ = gen(tmp_path)
    text = (out / "README.md").read_text("utf-8")
    assert "apps/peak-club" in text and "android studio" in text and "USB debugging" in text
    assert "uv run moq1 twin band-qc-01" in text and "adb reverse tcp:4242 tcp:4242" in text
    assert "--android" in text and "to be checked on the real device" in text
    assert "`zones`" in text and "`clients`" in text and "docs/compliance/" in text
    assert "moq1 compliance br" in text and "wellness only" in text
    assert "gradle -p apps/peak-club installDebug" in text
    for word in ("blood", "glucose"):
        assert word not in text.lower()


@pytest.mark.parametrize("name", appconfig.PROTECTED)
def test_the_repos_own_apps_are_protected(tmp_path, name):
    root = make_root(tmp_path)
    with pytest.raises(AppConfigError, match="belongs to the repo"):
        appconfig.generate_android_app(
            appconfig.load(GYM), root=root, source=SOURCE, out=root / "apps" / name, force=True
        )
    assert not (root / "apps" / name).exists()


def test_the_android_apps_are_protected():
    assert {"whitelabel-android", "android-sample"} <= set(appconfig.PROTECTED)
    with pytest.raises(AppConfigError, match="belongs to the repo"):
        appconfig.generate_android_app(
            appconfig.load(GYM),
            root=ROOT,
            source=SOURCE,
            out=ROOT / "apps" / "whitelabel-android",
            force=True,
        )


def test_an_app_must_be_two_levels_below_the_root(tmp_path):
    root = make_root(tmp_path)
    for out in (root / "x", root / "apps" / "a" / "b", tmp_path.parent / "z"):
        with pytest.raises(AppConfigError, match=r"<repo>/apps/<name>"):
            appconfig.generate_android_app(appconfig.load(GYM), root=root, source=SOURCE, out=out)


def test_a_rebuild_needs_force_and_an_app_made_by_moq1(tmp_path, no_gradle):
    root, out, _ = gen(tmp_path)
    config = appconfig.load(GYM) | {"platform": "android"}
    with pytest.raises(AppConfigError, match="not empty"):
        appconfig.generate_android_app(config, root=root, source=SOURCE, out=out)
    # local state survives a rebuild, stale files do not
    (out / ".gradle").mkdir()
    (out / "local.properties").write_text("sdk.dir=/x\n", encoding="utf-8")
    (out / "stale.txt").write_text("x", encoding="utf-8")
    (out / "app" / "build").mkdir()
    appconfig.generate_android_app(
        config | {"name": "new name"}, root=root, source=SOURCE, out=out, force=True
    )
    assert (out / ".gradle").is_dir() and (out / "local.properties").is_file()
    assert not (out / "stale.txt").exists() and not (out / "app" / "build").exists()
    assert "dev.moq1.app.new_name" in (out / "gradle.properties").read_text("utf-8")
    assert ">new name</string>" in (out / "app/src/main/res/values/brand.xml").read_text("utf-8")


def test_a_folder_not_made_by_moq1_is_never_touched(tmp_path):
    root = make_root(tmp_path)
    mine = root / "apps" / "mine"
    mine.mkdir()
    (mine / "keep.txt").write_text("keep", encoding="utf-8")
    for force in (False, True):
        with pytest.raises(AppConfigError):
            appconfig.generate_android_app(
                appconfig.load(GYM), root=root, source=SOURCE, out=mine, force=force
            )
    assert [p.name for p in mine.iterdir()] == ["keep.txt"]


def test_a_source_that_is_not_the_android_app_is_refused(tmp_path):
    root = make_root(tmp_path)
    with pytest.raises(AppConfigError, match="not the white-label android app"):
        appconfig.generate_android_app(
            appconfig.load(GYM), root=root, source=tmp_path, out=root / "apps" / "x"
        )


# --- the gradle wrapper


def test_wrapper_properties_only_without_gradle(tmp_path, no_gradle):
    _, out, summary = gen(tmp_path)
    assert summary["wrapper"] == "properties-only" and "9.9.2" in summary["wrapper_note"]
    text = (out / "gradle/wrapper/gradle-wrapper.properties").read_text("utf-8")
    assert (
        "distributionUrl=https\\://services.gradle.org/distributions/gradle-9.9.2-bin.zip" in text
    )
    for key in ("distributionBase", "distributionPath", "zipStoreBase", "zipStorePath"):
        assert f"{key}=" in text
    assert not (out / "gradlew").exists()
    assert not (out / "gradle/wrapper/gradle-wrapper.jar").exists()


def test_wrapper_gradlew_when_gradle_is_given(tmp_path):
    exe, log = fake_gradle(tmp_path)
    _, out, summary = gen(tmp_path, gradle=exe)
    assert summary["wrapper"] == "gradlew" and summary["wrapper_note"] is None
    assert (out / "gradlew").is_file() and (out / "gradlew.bat").is_file()
    assert (out / "gradle/wrapper/gradle-wrapper.jar").read_text("utf-8") == "fake jar\n"
    # our properties are kept, not the fake's
    assert "9.9.2" in (out / "gradle/wrapper/gradle-wrapper.properties").read_text("utf-8")
    args = log.read_text("utf-8").split()
    assert args[:3] == ["wrapper", "--gradle-version", "9.9.2"] and args[3] == "-p"
    # it ran in a scratch folder, not in the project
    assert Path(args[4]) != out and not Path(args[4]).exists()


def test_wrapper_gradlew_when_gradle_is_on_the_path(tmp_path, monkeypatch):
    exe, _ = fake_gradle(tmp_path)
    monkeypatch.setattr(appconfig.shutil, "which", lambda name: exe)
    _, _, summary = gen(tmp_path)
    assert summary["wrapper"] == "gradlew"


def test_a_failing_gradle_is_a_note_not_an_error(tmp_path):
    exe, _ = fake_gradle(tmp_path, tail='echo "boom: no network" >&2\nexit 3')
    _, out, summary = gen(tmp_path, gradle=exe)
    assert summary["wrapper"] == "properties-only"
    assert "exit 3" in summary["wrapper_note"] and "boom" in summary["wrapper_note"]
    assert (out / "gradle/wrapper/gradle-wrapper.properties").is_file()
    assert not (out / "gradlew").exists()


def test_a_gradle_that_cannot_start_is_a_note(tmp_path):
    _, out, summary = gen(tmp_path, gradle=str(tmp_path / "missing" / "gradle"))
    assert summary["wrapper"] == "properties-only" and "did not run" in summary["wrapper_note"]
    assert (out / "gradle/wrapper/gradle-wrapper.properties").is_file()


def test_a_gradle_that_makes_nothing_is_a_note(tmp_path):
    script = tmp_path / "gradle"
    script.write_text("#!/bin/sh\nexit 0\n", encoding="utf-8")
    script.chmod(script.stat().st_mode | stat.S_IEXEC)
    _, _, summary = gen(tmp_path, gradle=str(script))
    assert summary["wrapper"] == "properties-only"


def test_the_readme_names_gradlew_when_there_is_one(tmp_path):
    exe, _ = fake_gradle(tmp_path)
    _, out, _ = gen(tmp_path, gradle=exe)
    assert "apps/peak-club/gradlew -p apps/peak-club installDebug" in (out / "README.md").read_text(
        "utf-8"
    )


def test_the_wrapper_jar_is_git_ignored():
    text = (ROOT / ".gitignore").read_text("utf-8")
    assert "apps/*/gradle/wrapper/gradle-wrapper.jar" in text.splitlines()


# --- moq1 app new --platform android


def run_cli(capsys, *argv):
    code = main(list(argv))
    captured = capsys.readouterr()
    return code, captured.out, captured.err


@pytest.fixture
def cli_env(tmp_path, monkeypatch):
    root = make_root(tmp_path)
    monkeypatch.setenv(appconfig.APP_ROOT_ENV, str(root))
    monkeypatch.setattr(appcli, "launch", lambda *a, **k: pytest.fail("android launches nothing"))
    monkeypatch.setattr(appconfig.shutil, "which", lambda name: None)
    return root


def test_json_payload_shape(cli_env, capsys):
    root = cli_env
    code, out, _ = run_cli(
        capsys, "app", "new", "--from", str(GYM), "--platform", "android", "--json"
    )
    data = json.loads(out)
    assert code == 0 and data["ok"] is True and data["platform"] == "android"
    assert data["out"] == str((root / "apps" / "peak-club").resolve())
    assert data["application_id"] == "dev.moq1.app.peak_club"
    assert data["preview_only"] == ["zones", "clients"]
    assert data["studio_link"].startswith("https://moq1.dev/playground/?device=band-qc-01#studio&")
    assert data["wrapper"] == "properties-only" and data["wrapper_note"]
    for step in data["steps"]:
        assert set(step) in ({"who", "text"}, {"who", "text", "command"})
        assert step["who"] in ("human", "agent")
    humans = [s["text"] for s in data["steps"] if s["who"] == "human"]
    assert len(humans) == 4
    assert "android studio" in humans[0] and "USB debugging" in humans[1]
    assert "apps/peak-club" in humans[2] and "bluetooth" in humans[3]
    assert data["run"] == [
        "uv run --extra android moq1 twin band-qc-01 --android",
        "uv run moq1 twin band-qc-01",
        "adb reverse tcp:4242 tcp:4242",
        "gradle -p apps/peak-club installDebug",
    ]
    assert (root / "apps" / "peak-club" / "moq1.app.json").is_file()


def test_with_a_wrapper_the_command_line_uses_it(cli_env, capsys, monkeypatch, tmp_path):
    exe, _ = fake_gradle(tmp_path)
    monkeypatch.setattr(appconfig.shutil, "which", lambda name: exe)
    code, out, _ = run_cli(
        capsys, "app", "new", "--from", str(GYM), "--platform", "android", "--json"
    )
    data = json.loads(out)
    assert code == 0 and data["wrapper"] == "gradlew" and data["wrapper_note"] is None
    assert data["run"][-1] == "apps/peak-club/gradlew -p apps/peak-club installDebug"


def test_text_output_lists_the_steps_and_starts_nothing(cli_env, capsys):
    code, out, _ = run_cli(capsys, "app", "new", "--from", str(GYM), "--platform", "android")
    assert code == 0 and "it starts nothing" in out and "dev.moq1.app.peak_club" in out
    assert "[you]" in out and "[agent]" in out and "adb reverse tcp:4242 tcp:4242" in out
    assert "docs/agents/android.md" in out and "preview only" in out
    assert "to be checked on the real device" in out


def test_the_platform_of_the_config_is_used(cli_env, capsys, tmp_path):
    p = tmp_path / "c.json"
    p.write_text(json.dumps(cfg(name="from file")), encoding="utf-8")
    code, out, _ = run_cli(capsys, "app", "new", "--from", str(p), "--json")
    assert code == 0 and json.loads(out)["application_id"] == "dev.moq1.app.from_file"


def test_a_second_run_needs_force_and_exit_2_otherwise(cli_env, capsys):
    args = ("app", "new", "--from", str(GYM), "--platform", "android", "--json")
    assert run_cli(capsys, *args)[0] == 0
    code, out, _ = run_cli(capsys, *args)
    assert code == 2 and json.loads(out)["ok"] is False
    assert run_cli(capsys, *args, "--force")[0] == 0


def test_out_outside_apps_exits_2(cli_env, capsys, tmp_path):
    code, out, _ = run_cli(
        capsys,
        "app", "new", "--from", str(GYM), "--platform", "android",
        "--out", str(tmp_path / "x"), "--json",
    )  # fmt: skip
    assert code == 2 and "<repo>/apps/<name>" in json.loads(out)["error"]


def test_ios_is_still_planned(cli_env, capsys):
    code, out, _ = run_cli(capsys, "app", "new", "--from", str(GYM), "--platform", "ios", "--json")
    data = json.loads(out)
    assert code == 0 and data["status"] == "planned" and "out" not in data
    assert list((cli_env / "apps").iterdir()) == []


def test_the_help_says_android_is_built(capsys):
    main(["app", "new", "--help"])
    help_text = " ".join(capsys.readouterr().out.split())
    assert "--platform {web,android,ios}" in help_text
    assert "docs/agents/android.md" in help_text and "ios is planned" in help_text
