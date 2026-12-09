"""The white-label example brands, their schema and the local webhook receiver."""

import importlib.util
import json
import re
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent
APP = ROOT / "apps" / "whitelabel-web"
INTEGRATIONS = ROOT / "integrations"
SCHEMA = json.loads((APP / "brand.schema.json").read_text())
EXAMPLES = sorted(p.parent.name for p in INTEGRATIONS.glob("*/brand.json"))
SHIPPED = {"gym-chain", "sleep-programme", "corporate-wellness"}
MODULES = {"live", "workouts", "sleep", "history", "integrations"}


def _validator() -> Draft202012Validator:
    return Draft202012Validator(SCHEMA)


def _errors(brand: object) -> list[str]:
    return [f"{'.'.join(map(str, e.path))}: {e.message}" for e in _validator().iter_errors(brand)]


def test_the_schema_is_a_valid_json_schema():
    Draft202012Validator.check_schema(SCHEMA)


def test_the_three_examples_ship():
    assert set(EXAMPLES) >= SHIPPED


@pytest.mark.parametrize("brand_id", EXAMPLES)
def test_example_brand_validates_against_the_schema(brand_id):
    brand = json.loads((INTEGRATIONS / brand_id / "brand.json").read_text())
    assert _errors(brand) == []
    assert re.fullmatch(r"[a-z0-9-]+", brand_id)


@pytest.mark.parametrize("brand_id", EXAMPLES)
def test_example_brand_has_readme_and_logo(brand_id):
    folder = INTEGRATIONS / brand_id
    assert (folder / "README.md").is_file(), f"{brand_id} needs a README.md"
    brand = json.loads((folder / "brand.json").read_text())
    assert (folder / brand["logo"]).is_file(), f"{brand_id}: logo {brand['logo']} is missing"
    assert set(brand["features"]) <= MODULES


@pytest.mark.parametrize("brand_id", EXAMPLES)
def test_example_brand_is_wellness_only_and_local(brand_id):
    text = (INTEGRATIONS / brand_id / "brand.json").read_text().lower()
    for word in ("blood", "glucose", "pressure"):
        assert word not in text
    brand = json.loads(text)
    hook = brand.get("integrations", {}).get("webhook")
    if hook:
        # examples point at the local receiver and carry no token or query string
        assert re.fullmatch(r"http://127\.0\.0\.1:\d+/[a-z0-9/-]*", hook["url"]), hook["url"]


def test_the_default_brand_validates():
    assert _errors(json.loads((APP / "public" / "brand.json").read_text())) == []


def test_the_schema_rejects_what_it_should():
    ok = {"name": "x"}
    assert _errors(ok) == []
    assert _errors({}) != []  # name is required
    assert _errors({**ok, "extra": 1}) != []
    assert _errors({**ok, "logo": "javascript:alert(1)"}) != []
    assert _errors({**ok, "colors": {"primary": "not a colour"}}) != []
    assert _errors({**ok, "workout": {"maxHr": 10}}) != []
    hook = {"url": "https://example.com/h", "events": ["workout.finished"]}
    assert _errors({**ok, "integrations": {"webhook": hook}}) == []
    assert _errors({**ok, "integrations": {"webhook": {**hook, "events": []}}}) != []
    assert _errors({**ok, "integrations": {"webhook": {**hook, "events": ["x"]}}}) != []
    assert _errors({**ok, "integrations": {"webhook": {**hook, "url": "ftp://x"}}}) != []
    # https only, except the local receiver
    for url in ("http://127.0.0.1:8787/x", "http://localhost/x", "http://localhost:3000"):
        assert _errors({**ok, "integrations": {"webhook": {**hook, "url": url}}}) == [], url
    for url in (
        "http://example.com/h",
        "http://localhost.evil.test/h",
        "http://127.0.0.1.evil.test/",
    ):
        assert _errors({**ok, "integrations": {"webhook": {**hook, "url": url}}}) != [], url
    for logo in ("../x.svg", "a/../x.svg", "/etc/x.svg", ".."):
        assert _errors({**ok, "logo": logo}) != [], logo
    for logo in ("logo.svg", "img/logo.svg", "a..b.svg"):
        assert _errors({**ok, "logo": logo}) == [], logo
    # a remote logo would be a third-party request: relative paths only
    for logo in ("https://cdn.example.com/logo.png", "http://x.test/l.png", "//x.test/l.png"):
        assert _errors({**ok, "logo": logo}) != [], logo


def test_font_and_background_fields():
    ok = {"name": "x"}
    for font in ("inter", "system", "mono"):
        assert _errors({**ok, "font": font}) == [], font
    assert _errors({**ok, "font": "comic"}) != []
    for background in ("plain", "tinted", "gradient"):
        assert _errors({**ok, "background": background}) == [], background
    assert _errors({**ok, "background": "neon"}) != []


def test_region_and_privacy_policy_fields():
    ok = {"name": "x"}
    regions = SCHEMA["properties"]["region"]["enum"]
    assert "unknown" in regions
    for region in regions:
        assert _errors({**ok, "region": region}) == [], region
    assert _errors({**ok, "region": "mars"}) != []
    for link in ("privacy-policy.html", "docs/policy.html", "https://policy.example.test/p"):
        assert _errors({**ok, "privacyPolicy": link}) == [], link
    for link in ("javascript:alert(1)", "http://policy.example.test/p", "../p.html", "/p.html"):
        assert _errors({**ok, "privacyPolicy": link}) != [], link


def test_example_brands_carry_their_region():
    def region(brand_id):
        return json.loads((INTEGRATIONS / brand_id / "brand.json").read_text()).get("region")

    assert region("gym-chain") == "br"
    assert region("sleep-programme") == "eu"
    assert region("corporate-wellness") == "us-ca"
    # the default brand has none: the strictest defaults
    assert "region" not in json.loads((APP / "public" / "brand.json").read_text())


def test_corporate_wellness_records_workouts():
    brand = json.loads((INTEGRATIONS / "corporate-wellness" / "brand.json").read_text())
    assert brand["features"] == ["live", "workouts", "history", "integrations"]
    assert "webhook" not in brand.get("integrations", {})


# --- the receiver and its sample payloads


def _load_receiver():
    path = INTEGRATIONS / "receiver" / "receive.py"
    spec = importlib.util.spec_from_file_location("moq1_receiver", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def receiver():
    module = _load_receiver()
    server = module.Receiver(("127.0.0.1", 0), fail_first=1)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    yield module, server
    server.shutdown()
    server.server_close()


def _post(server, body: bytes, content_type: str = "application/json") -> int:
    url = f"http://127.0.0.1:{server.server_port}/gym"
    request = urllib.request.Request(url, data=body, headers={"Content-Type": content_type})
    try:
        with urllib.request.urlopen(request, timeout=5) as response:
            return response.status
    except urllib.error.HTTPError as err:
        return err.code


def test_receiver_binds_to_loopback_only(receiver):
    module, server = receiver
    assert module.HOST == "127.0.0.1"
    assert server.server_address[0] == "127.0.0.1"


@pytest.mark.parametrize("event", ["workout.finished", "sleep.synced"])
def test_sample_payloads_have_the_documented_shape(event):
    sample = json.loads((INTEGRATIONS / "receiver" / "samples" / f"{event}.json").read_text())
    assert sample["schema"] == "moq1.session.v1"
    assert sample["event"] == event
    assert set(sample["device"]) == {"id", "platform"}
    assert {"id", "sentAt"} <= set(sample)
    allowed = {"schema", "event", "id", "sentAt", "device", "workout", "sleep"}
    assert set(sample) <= allowed
    text = json.dumps(sample).lower()
    assert not re.search(r"name|mail|blood|glucose", text)
    if event == "workout.finished":
        assert len(sample["workout"]["zoneSec"]) == 6
    else:
        for night in sample["sleep"]["nights"]:
            assert night["totalMinutes"] == sum(s["minutes"] for s in night["stages"])


def test_receiver_accepts_samples_and_can_fail_first(receiver):
    _, server = receiver
    body = (INTEGRATIONS / "receiver" / "samples" / "workout.finished.json").read_bytes()
    assert _post(server, body) == 500  # --fail-first 1
    assert _post(server, body) == 204
    assert [p["event"] for p in server.received] == ["workout.finished"]


def test_receiver_keeps_only_the_last_50_payloads(receiver):
    module, server = receiver
    server.fail_remaining = 0
    for n in range(module.MAX_KEPT + 7):
        server.keep({"schema": "moq1.session.v1", "n": n})
    assert len(server.received) == module.MAX_KEPT
    assert server.received[0]["n"] == 7


def test_receiver_log_text_is_printable_ascii_and_short(receiver):
    module, _ = receiver
    shown = module.printable("/a\x1b[31m\nbé" + "x" * 500)
    assert all(" " <= c <= "~" for c in shown.replace("...", ""))
    assert len(shown) <= module.MAX_PATH_SHOWN + 3
    assert "\x1b" not in shown and "\n" not in shown


def test_receiver_is_threaded_with_a_socket_timeout(receiver):
    module, server = receiver
    assert isinstance(server, module.ThreadingHTTPServer)
    assert module.Handler.timeout == module.READ_TIMEOUT


def test_receiver_refuses_other_payloads(receiver):
    _, server = receiver
    server.fail_remaining = 0
    assert _post(server, b"not json") == 400
    assert _post(server, json.dumps({"schema": "other.v9"}).encode()) == 400
    assert _post(server, json.dumps([1, 2]).encode()) == 400
    assert server.received == []


def test_receiver_answers_the_cors_preflight(receiver):
    _, server = receiver
    request = urllib.request.Request(f"http://127.0.0.1:{server.server_port}/gym", method="OPTIONS")
    with urllib.request.urlopen(request, timeout=5) as response:
        assert response.status == 204
        assert response.headers["Access-Control-Allow-Origin"] == "*"
        assert "POST" in response.headers["Access-Control-Allow-Methods"]
