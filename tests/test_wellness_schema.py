"""The normalized wellness data schema (docs/integrate/wellness-data.schema.json)."""

import copy
import json
import re
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parent.parent
SCHEMA_PATH = ROOT / "docs" / "integrate" / "wellness-data.schema.json"
SAMPLES = ROOT / "docs" / "integrate" / "samples"
WEBHOOK_SAMPLES = ROOT / "integrations" / "receiver" / "samples"

SCHEMA = json.loads(SCHEMA_PATH.read_text())
VALIDATOR = Draft202012Validator(SCHEMA)

# Wellness only: these must not appear in the schema, the samples or the integrate docs.
FORBIDDEN = re.compile(
    r"blood[ -]?pressure|glucose|systolic|diastolic|mmhg|mg/dl|\bbp\b|bloodsugar", re.I
)


def _errors(doc):
    return sorted(VALIDATOR.iter_errors(doc), key=lambda e: list(e.path))


def _normalize_webhook(payload: dict) -> dict:
    """The documented mapping from a moq1.session.v1 payload to moq1.wellness.v1."""
    base = {"deviceId": payload["device"]["id"] or "unknown", "source": "twin"}
    doc: dict = {"schema": "moq1.wellness.v1", "generatedAt": payload["sentAt"]}
    if "workout" in payload:
        doc["workouts"] = [{**base, **payload["workout"]}]
    if "sleep" in payload:
        nights = []
        for night in payload["sleep"]["nights"]:
            stages = []
            for s in night["stages"]:
                if isinstance(s["stage"], int):
                    stages.append(
                        {"stage": "unspecified", "rawStage": s["stage"], "minutes": s["minutes"]}
                    )
                else:
                    stages.append(s)
            nights.append({**base, "confidence": "vendor-doc", **night, "stages": stages})
        doc["sleep"] = nights
    return doc


def test_schema_is_valid_draft_2020_12():
    Draft202012Validator.check_schema(SCHEMA)
    assert SCHEMA["$schema"] == "https://json-schema.org/draft/2020-12/schema"


@pytest.mark.parametrize("path", sorted(SAMPLES.glob("*.json")), ids=lambda p: p.name)
def test_samples_validate(path):
    assert _errors(json.loads(path.read_text())) == []


def test_samples_exist():
    assert {p.name for p in SAMPLES.glob("*.json")} >= {
        "wellness-twin.json",
        "wellness-minimal.json",
    }


def test_full_sample_covers_every_series():
    doc = json.loads((SAMPLES / "wellness-twin.json").read_text())
    for key in ("workouts", "heartRate", "sleep", "steps", "spo2", "hrv"):
        assert doc[key], key


@pytest.mark.parametrize("path", sorted(WEBHOOK_SAMPLES.glob("*.json")), ids=lambda p: p.name)
def test_webhook_payloads_map_to_the_schema(path):
    payload = json.loads(path.read_text())
    assert payload["schema"] == "moq1.session.v1"
    assert _errors(_normalize_webhook(payload)) == []


def test_webhook_unnamed_stage_maps_to_unspecified():
    payload = json.loads((WEBHOOK_SAMPLES / "sleep.synced.json").read_text())
    payload["sleep"]["nights"][0]["stages"].append({"stage": 1, "minutes": 5})
    doc = _normalize_webhook(payload)
    assert _errors(doc) == []
    assert doc["sleep"][0]["stages"][-1] == {"stage": "unspecified", "rawStage": 1, "minutes": 5}


def test_provenance_is_required():
    doc = json.loads((SAMPLES / "wellness-minimal.json").read_text())
    for key in ("deviceId", "source", "confidence"):
        broken = copy.deepcopy(doc)
        del broken["heartRate"][0][key]
        assert _errors(broken), key


@pytest.mark.parametrize(
    "mutate",
    [
        lambda d: d["heartRate"][0].update(source="phone"),
        lambda d: d["heartRate"][0].update(confidence="great"),
        lambda d: d["heartRate"][0]["samples"][0].update(time="2026-09-21T14:00:05+02:00"),
        lambda d: d["heartRate"][0]["samples"][0].update(time="2026-09-21 14:00:05"),
        lambda d: d["heartRate"][0]["samples"][0].update(bpm=0),
        lambda d: d["heartRate"][0]["samples"][0].update(bpm=72.5),
        lambda d: d["heartRate"][0].update(unexpected=1),
        lambda d: d.update(schema="moq1.wellness.v2"),
        lambda d: d.update(
            spo2=[
                {
                    "deviceId": "band-qc-01",
                    "source": "twin",
                    "confidence": "unknown",
                    "samples": [{"time": "2026-09-21T14:00:05Z", "percent": 0.97}],
                }
            ]
        ),
        lambda d: d.update(
            hrv=[
                {
                    "deviceId": "band-qc-01",
                    "source": "twin",
                    "confidence": "unknown",
                    "samples": [{"time": "2026-09-21T14:00:05Z", "value": 40}],
                }
            ]
        ),
    ],
)
def test_bad_documents_are_refused(mutate):
    doc = json.loads((SAMPLES / "wellness-minimal.json").read_text())
    mutate(doc)
    assert _errors(doc)


def test_optional_series_validate_when_present():
    base = {"deviceId": "band-qc-01", "source": "twin", "confidence": "unknown"}
    doc = {
        "schema": "moq1.wellness.v1",
        "temperature": [
            {
                **base,
                "site": "unknown",
                "samples": [{"time": "2026-09-21T14:00:05Z", "celsius": 36.4}],
            }
        ],
    }
    assert _errors(doc) == []


def test_no_blood_pressure_or_glucose_anywhere():
    files = [SCHEMA_PATH, *SAMPLES.glob("*.json"), *(ROOT / "docs" / "integrate").glob("*.md")]
    for path in files:
        assert not FORBIDDEN.search(path.read_text()), path.name
