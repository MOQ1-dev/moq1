"""Reports and the ``verified:`` block for ``moq1 device verify``.

A real run writes ``<date>-<time>.md`` and ``.json`` next to the device spec and records what it
proved in a ``verified:`` block at the very end of ``device.yaml``. A simulated run writes
``simulated.md`` and ``simulated.json`` (overwritten each time) and never touches ``device.yaml``.

Personal data: in a real report, health values are replaced by "in range" and their hex by
"(redacted: health data)"; battery, versions, times and frame structure may be shown. The raw
packets stay in the capture file under ``captures/`` (gitignored).
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any

from moq1 import __version__
from moq1.device.probes import ProbeResult
from moq1.device.verify import CheckResult, is_health
from moq1.spec import SpecError, read_yaml

MARKER = "# --- verified: written by moq1 device verify; do not edit by hand ---"
REDACTED = "(redacted: health data)"


class VerifyWriteError(Exception):
    """The verified block could not be written (the file is left as it was)."""


# ----------------------------------------------------------------------------- report


def upgraded_targets(results: list[CheckResult]) -> list[str]:
    """Targets proven by the verified checks, without repeats, in check order."""
    out: list[str] = []
    for r in results:
        if r.status == "verified":
            out += [t for t in r.targets if t not in out]
    return out


def _health_entry(entry: dict[str, Any], own: bool) -> bool:
    """Per packet: health data, or a packet that cannot be told apart from it.

    Every packet of a health check counts. Elsewhere a packet counts when its own command is a
    health command (a stray live answer, a device report) or when it did not decode at all.
    """
    cmd = entry.get("command")
    return own or is_health(cmd) or (cmd is None and entry.get("dir") == "notify")


def _scrub(text: str, hexes: set[str]) -> str:
    for h in hexes:
        text = text.replace(h, REDACTED)
    return text


def _redact(result: dict[str, Any], own: bool | None = None) -> dict[str, Any]:
    """The real-report form of one result: health packets lose their hex and values.

    ``own`` says every packet of the result is health data (default: the result's own command is
    a health command); probes pass it because they have no single command."""
    if own is None:
        own = is_health(result.get("command"))
    evidence = result.get("evidence", [])
    hexes = {e["hex"] for e in evidence if e.get("hex") and _health_entry(e, own)}
    if not evidence and not own:
        return result
    out = dict(result)
    out["evidence"] = [
        {
            **e,
            "hex": REDACTED,
            **{k: REDACTED for k in ("summary", "note") if k in e},
        }
        if _health_entry(e, own)
        else e
        for e in evidence
    ]
    if own:
        out["conflicts"] = [
            {**c, "band": f"a value the spec does not allow {REDACTED}"}
            for c in result.get("conflicts", [])
        ]
    else:
        out["conflicts"] = [
            {**c, "band": _scrub(c["band"], hexes)} for c in result.get("conflicts", [])
        ]
    if out["conflicts"] and out["status"] == "conflict":
        out["detail"] = f"conflict: {out['conflicts'][0]['band']}"
    return out


def _probe_row(probe: ProbeResult, simulated: bool) -> dict[str, Any]:
    """One probe for the report; in a real report health packets and their hex are redacted
    (also where a text quotes them), and so are the body-derived ``figures``. Answers carry no
    body numbers by construction (see ``moq1.device.probes``)."""
    row = probe.to_dict(evidence=True)
    if simulated:
        return row
    if row.get("figures"):
        row["figures"] = REDACTED
    evidence = row["evidence"]
    hexes = {e["hex"] for e in evidence if e.get("hex") and _health_entry(e, probe.health)}
    row["evidence"] = _redact({"evidence": evidence, "conflicts": [], "status": ""}, probe.health)[
        "evidence"
    ]
    for key in ("answer", "how", "spec_change"):
        if row.get(key):
            row[key] = _scrub(row[key], hexes)
    return row


def build_report(
    device: str,
    results: list[CheckResult],
    simulated: bool,
    dry_run: bool,
    now: datetime,
    probes: list[ProbeResult] | None = None,
) -> dict[str, Any]:
    rows = [r.to_dict(evidence=True) for r in results]
    if not simulated:
        rows = [_redact(r) for r in rows]
    conflicts = [
        {"check": r["check"], "command": r["command"], "conflicts": r["conflicts"]}
        for r in rows
        if r["status"] == "conflict"
    ]
    would = upgraded_targets(results)
    report: dict[str, Any] = {
        "ok": not conflicts,
        "simulated": simulated,
        "dry_run": dry_run,
        "device": device,
        "date": now.strftime("%Y-%m-%d"),
        "generated": now.strftime("%Y-%m-%d %H:%M:%S"),
        "moq1": __version__,
        "address": "simulated twin (no real band)" if simulated else "real band",
        "results": rows,
        "would_upgrade": would,
        "conflicts": conflicts,
    }
    if probes is not None:  # probes never change ok, conflicts or what is upgraded
        report["probes"] = [_probe_row(p, simulated) for p in probes]
    return report


def _packet_line(e: dict[str, Any]) -> str:
    what = e.get("summary") or e.get("note") or ""
    return f"{e.get('dir', ''):6} {e.get('char', '')[:8]}  {e.get('hex', '')}  {what}".rstrip()


def render_markdown(report: dict[str, Any], upgraded: list[str]) -> str:
    sim = report["simulated"]
    word = "it would upgrade" if (sim or report["dry_run"]) else "upgraded"
    L = [f"# verification report: {report['device']}", ""]
    if sim:
        L += [
            "> **SIMULATED.** this is a practice run against the device twin, not the real band.",
            "> nothing here proves anything about the band; `device.yaml` was not changed.",
            "",
        ]
    elif report["dry_run"]:
        L += ["> **dry run.** the report was written, but `device.yaml` was not changed.", ""]
    L += [
        "| | |",
        "|---|---|",
        f"| device | {report['device']} |",
        f"| date | {report['date']} |",
        f"| run | {'simulated' if sim else 'real band'} |",
        f"| moq1 | {report['moq1']} |",
        f"| address | {report['address']} |",
        f"| generated | {report['generated']} |",
        "",
        "## summary",
        "",
        f"| check | status | targets {word} |",
        "|---|---|---|",
    ]
    for r in report["results"]:
        n = len(r["targets"])
        L.append(f"| {r['check']} | {r['status']} | {n if r['status'] == 'verified' else 0} |")
    L += ["", f"targets {word}:", ""]
    shown = report["would_upgrade"] if (sim or report["dry_run"]) else upgraded
    L += [f"- `{t}`" for t in shown] or ["- none"]
    L += ["", "## conflicts", ""]
    if not report["conflicts"]:
        L.append("none.")
    for c in report["conflicts"]:
        L.append(f"### {c['check']}")
        for x in c["conflicts"]:
            L += [f"- the spec says: {x['spec']}", f"- the band sent: {x['band']}"]
        L.append("")
    probes = report.get("probes")
    if probes is not None:
        L += _open_questions(probes, sim)
    L += ["", "## skipped and not upgraded", ""]
    extra = False
    for r in report["results"]:
        if r["status"] == "skipped":
            L.append(f"- {r['check']}: skipped. {r['detail']}")
            extra = True
        elif r["status"] == "no-answer":
            L.append(f"- {r['check']}: no answer. {r['detail']}")
            extra = True
        for text in r.get("inconclusive", []):
            L.append(f"- {r['check']}: inconclusive. {text}")
            extra = True
        for text in r.get("observed", []):
            L.append(f"- {r['check']}: observed, meaning not proven: {text}")
            extra = True
        for text in r.get("notes", []):
            L.append(f"- {r['check']}: note. {text}")
            extra = True
    if not extra:
        L.append("nothing.")
    L += ["", "## evidence", ""]
    if not sim:
        L += [f'health values are replaced by "in range" and their hex by "{REDACTED}".', ""]
    for r in report["results"]:
        if not r.get("evidence"):
            continue
        L += [f"### {r['check']} ({r['status']})", "", r["detail"], "", "```"]
        L += [_packet_line(e) for e in r["evidence"]]
        L += ["```", ""]
    for p in probes or []:
        if not p.get("evidence"):
            continue
        L += [f"### probe: {p['question']} ({p['status']})", "", "```"]
        L += [_packet_line(e) for e in p["evidence"]]
        L += ["```", ""]
    return "\n".join(L).rstrip() + "\n"


def _cell(text: str | None) -> str:
    return (text or "-").replace("|", "/").replace("\n", " ")


def _open_questions(probes: list[dict[str, Any]], sim: bool) -> list[str]:
    """The "open questions" section: what the probes saw. They never change the spec."""
    L = ["", "## open questions", ""]
    L += [
        "probes ask the band about places where the spec's sources disagree. they only report; "
        "`device.yaml` is never edited from a probe.",
        "",
    ]
    if sim:
        L += ["every answer below is the twin's own behaviour, not evidence about the band.", ""]
    L += ["| question | conflict | status | answer |", "|---|---|---|---|"]
    for p in probes:
        row = [p["question"], _cell(p.get("conflict")), p["status"], _cell(p["answer"])]
        L.append("| " + " | ".join(row) + " |")
    for p in probes:
        L += ["", f"### {p['question']}", "", f"- asks: {p['asks']}", f"- how: {p['how']}"]
        if p.get("figures"):
            L.append(f"- figures: {p['figures']}")
        if p.get("spec_change"):
            L.append(f"- if the answer holds, change the spec: {p['spec_change']}")
    L.append("")
    return L


def write_report(
    report: dict[str, Any], upgraded: list[str], directory: Path, now: datetime
) -> Path:
    """Write the .md and .json report; return the .md path."""
    directory.mkdir(parents=True, exist_ok=True)
    stem = "simulated" if report["simulated"] else now.strftime("%Y-%m-%d-%H%M%S")
    md = directory / f"{stem}.md"
    md.write_text(render_markdown(report, upgraded), encoding="utf-8")
    payload = {**report, "upgraded": upgraded}
    (directory / f"{stem}.json").write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return md


# ----------------------------------------------------------------------------- device.yaml


def render_block(entries: dict[str, tuple[str, str]]) -> str:
    lines = [MARKER, "verified:"]
    for target in sorted(entries):
        date, report = entries[target]
        lines += [
            f'  - target: "{target}"',
            f'    date: "{date}"',
            f'    report: "{report}"',
        ]
    return "\n".join(lines) + "\n"


def merged_text(original: str, new: list[str], date: str, report: str, existing: list[Any]) -> str:
    """The device.yaml text with an updated verified block; every byte above the marker is kept."""
    entries: dict[str, tuple[str, str]] = {}
    for e in existing:
        if isinstance(e, dict) and {"target", "date", "report"} <= set(e):
            entries[str(e["target"])] = (str(e["date"]), str(e["report"]))
    for target in new:
        old = entries.get(target)
        if old is None or old[0] <= date:  # the newest date wins; the same date: the newer run
            entries[target] = (date, report)
    if MARKER in original:
        head = original[: original.index(MARKER)]
    else:
        head = original if original.endswith("\n") else original + "\n"
        head += "\n"
    return head + render_block(entries)


def write_verified_block(
    device_yaml: Path, targets: list[str], date: str, report: str, root: Path
) -> None:
    """Record ``targets`` in the verified block; restore the file if it no longer validates."""
    from moq1.spec.validate import validate_path

    original = device_yaml.read_text(encoding="utf-8")
    try:
        existing = read_yaml(device_yaml).get("verified") or []
    except SpecError as e:
        raise VerifyWriteError(str(e)) from e
    device_yaml.write_text(merged_text(original, targets, date, report, existing), encoding="utf-8")
    issues = validate_path(device_yaml, root)
    if issues:
        device_yaml.write_text(original, encoding="utf-8")
        raise VerifyWriteError(
            f"{device_yaml} no longer validates after the update (restored): {issues[0]}"
        )
