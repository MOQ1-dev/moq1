"""The checks behind ``moq1 device verify``: run spec commands on a device, judge the answers.

Every check ends in one status:

- ``verified``: the band answered as the spec says; ``targets`` lists the spec items this proves;
- ``conflict``: the band answered, and the answer contradicts the spec (``conflicts`` holds what
  the spec says and what the band sent);
- ``no-answer``: nothing usable arrived in time (not a conflict, nothing is upgraded);
- ``skipped``: not run, with the reason.

Targets use the grammar of ``verified:`` in device.yaml (see ``moq1.spec.resolve_target``).
Fields whose spec confidence is ``unknown`` are never targets: they are listed under
``observed`` ("seen, meaning not proven"). Nothing here knows a protocol byte: request values
come from the spec's examples (``moq1.device.examples``), the rest from the spec's fields.
"""

from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

from moq1.device.ble import BleError
from moq1.device.examples import request_values
from moq1.device.session import Answer, DeviceSession, Result

REQUEST_WAIT = 5.0
HISTORY_WAIT = 8.0
HR_WINDOW_S = 20.0
HR_MIN_ANSWERS = 3
HR_PLAUSIBLE = (30, 220)  # bpm; outside this a reading is not believable for a worn band
KEEPALIVE_S = 10.0  # not in the spec (it documents no period); a host choice
STOP_SETTLE_S = 1.0  # let answers already in flight arrive after a stop
STOP_WINDOW_S = 3.0  # then no heart-rate answer may arrive for this long
BATTERY_SMALL_SCALE = 8  # the spec records a 0-8 scale in one source; levels up to 8 are ambiguous

# Commands whose answers carry no personal health data. Real reports redact the hex and values
# of EVERY other command (fail closed: a new history command is redacted until listed here).
# realtime_keepalive stays out: the vendor parser reads a heart rate from its answer (C04).
NOT_HEALTH_COMMANDS = frozenset(
    {
        "battery",
        "blink",
        "device_support",
        "find_device",
        "firmware_version",
        "hardware_version",
        "heart_rate_settings",
        "realtime_stop",
        "reboot",
        "set_time",
        "touch_control",
    }
)


def is_health(command: str | None) -> bool:
    """True when a command's packets may carry health data (anything not known to be safe)."""
    return command is not None and command not in NOT_HEALTH_COMMANDS


# Run by a dedicated check; the generic pass leaves them out.
DEDICATED = frozenset(
    {
        "firmware_version",
        "hardware_version",
        "battery",
        "set_time",
        "realtime_start",
        "realtime_stop",
        "steps_history",
    }
)
SKIP_REASONS = {
    "reboot": "drops the bluetooth link (and may power the band off); never sent by verify",
}
NO_ANSWER_REASON = (
    "no answer is expected, so the host cannot see whether the band acted; "
    "a person must watch or listen (use `moq1 device send`)"
)


@dataclass
class CheckResult:
    check: str
    command: str | None
    status: str
    detail: str
    targets: list[str] = field(default_factory=list)  # proven; only set when verified
    observed: list[str] = field(default_factory=list)  # seen, meaning not proven
    inconclusive: list[str] = field(default_factory=list)  # seen, not enough to upgrade
    notes: list[str] = field(default_factory=list)
    conflicts: list[dict[str, str]] = field(default_factory=list)  # {"spec": ..., "band": ...}
    relies_on_unknown: list[str] = field(default_factory=list)
    evidence: list[dict[str, Any]] = field(default_factory=list)

    def to_dict(self, evidence: bool = False) -> dict[str, Any]:
        out: dict[str, Any] = {
            "check": self.check,
            "command": self.command,
            "status": self.status,
            "targets": list(self.targets),
            "detail": self.detail,
        }
        for key in ("observed", "inconclusive", "notes", "conflicts", "relies_on_unknown"):
            if getattr(self, key):
                out[key] = list(getattr(self, key))
        if evidence:
            out["evidence"] = [dict(e) for e in self.evidence]
        return out


# ----------------------------------------------------------------------------- spec helpers


def evidence_record(r: dict[str, Any]) -> dict[str, Any]:
    """One logged packet in the report's evidence shape."""
    keep = ("dir", "char", "hex", "command", "kind", "summary", "note")
    return {k: r[k] for k in keep if r.get(k) not in (None, "")}


def evidence_since(session: DeviceSession, mark: int) -> list[dict[str, Any]]:
    """The packets logged since ``mark`` (a ``len(session.log)`` taken earlier)."""
    return [evidence_record(r) for r in session.log[mark:] if r.get("type") == "packet"]


def layout_fields(cmd: dict[str, Any], section: str, kind: str | None = None) -> list[dict]:
    """Fields of a command's request, or of one packet kind (or the single layout) of its answer."""
    if section == "request":
        return (cmd.get("request") or {}).get("fields", [])
    resp = cmd.get("response") or {}
    if resp.get("packets"):
        pk = next((p for p in resp["packets"] if p["kind"] == kind), None)
        return pk.get("fields", []) if pk else []
    return resp.get("fields", [])


def field_targets(
    cmd: dict[str, Any],
    section: str,
    kind: str | None = None,
    only: set[str] | None = None,
) -> tuple[list[str], list[str]]:
    """``(targets, observed)`` for a layout: unknown-confidence fields are observed only."""
    targets: list[str] = []
    observed: list[str] = []
    prefix = f"field:{cmd['name']}.{section}" + (f".{kind}" if kind else "")
    for f in layout_fields(cmd, section, kind):
        if only is not None and f["name"] not in only:
            continue
        (observed if f.get("confidence") == "unknown" else targets).append(f"{prefix}.{f['name']}")
    return targets, observed


def _framing_says(fr: Any) -> str:
    if getattr(fr, "length", None) and getattr(fr, "checksum_known", False):
        a, b = fr.checksum_covers
        return (
            f"{fr.length}-byte packets, {fr.checksum_algorithm} checksum of bytes {a}..{b} "
            f"at offset {fr.checksum_offset}"
        )
    return f"framing {fr.name}"


# ----------------------------------------------------------------------------- the verifier


class Verifier:
    """Runs the checks over one connected ``DeviceSession``."""

    def __init__(self, session: DeviceSession):
        self.session = session
        self.codec = session.codec
        self.spec = session.spec
        self.heard: list[Answer] = []
        session.on_answer(self.heard.append)

    # --- plumbing

    def _mark(self) -> int:
        return len(self.session.log)

    def _evidence(self, mark: int) -> list[dict[str, Any]]:
        return evidence_since(self.session, mark)

    def _unknown(self, res: Result | None) -> list[str]:
        if res is None:
            return []
        out = list(res.unknown_fields)
        for a in res.answers:
            out += [u for u in a.unknown_fields if u not in out]
        return sorted(set(out))

    def _problems(self, evidence: list[dict[str, Any]], expected: str | None) -> list[dict]:
        """Conflicts in one check's packets: bad framing, const mismatch, wrong command."""
        fr = self.codec.framings[self.codec.default_framing]
        found: list[dict[str, str]] = []
        for r in evidence:
            if r.get("dir") != "notify":
                continue
            note = r.get("note", "")
            if r.get("command") is None and "cannot decode" in note:
                found.append({"spec": _framing_says(fr), "band": f"{r.get('hex', '')} ({note})"})
            elif "differs from const" in note:
                found.append(
                    {
                        "spec": "that field always carries the fixed value the spec lists (const)",
                        "band": f"{r.get('hex', '')} ({note})",
                    }
                )
        if expected:
            got = [r for r in evidence if r.get("dir") == "notify" and r.get("command")]
            if got and not any(r["command"] == expected for r in got):
                other = sorted(
                    {r["command"] for r in got if r["command"] not in self.codec.notifications}
                )
                if other:
                    found.append(
                        {
                            "spec": f"the answer to {expected} is a {expected} packet",
                            "band": f"a reply for {', '.join(other)} arrived instead",
                        }
                    )
        return found

    def _done(
        self,
        check: str,
        command: str | None,
        status: str,
        detail: str,
        mark: int,
        res: Result | None = None,
        **kw: Any,
    ) -> CheckResult:
        evidence = self._evidence(mark)
        conflicts = kw.pop("conflicts", []) + self._problems(evidence, command)
        if conflicts and status in ("verified", "no-answer"):
            status = "conflict"
            if not detail.startswith("conflict"):
                detail = f"conflict: {conflicts[0]['band']} (spec: {conflicts[0]['spec']})"
        if status != "verified":
            kw.pop("targets", None)
        return CheckResult(
            check,
            command,
            status,
            detail,
            conflicts=conflicts,
            relies_on_unknown=self._unknown(res),
            evidence=evidence,
            **kw,
        )

    def _skip(self, check: str, command: str | None, why: str) -> CheckResult:
        return CheckResult(check, command, "skipped", why)

    def _ranges(self, cmd: dict[str, Any], answers: list[Answer]) -> list[dict[str, str]]:
        """Out-of-range values in decoded answers (ranges come from the spec's fields)."""
        bad: list[dict[str, str]] = []
        for a in answers:
            kind = a.kind if (cmd.get("response") or {}).get("packets") else None
            for f in layout_fields(cmd, "response", kind):
                rng, value = f.get("range"), a.values.get(f["name"])
                numeric = isinstance(value, int | float) and not isinstance(value, bool)
                if rng and numeric and not rng[0] <= value <= rng[1]:
                    bad.append(
                        {
                            "spec": f"{cmd['name']}.{f['name']} is within {rng[0]}..{rng[1]}",
                            "band": f"{f['name']} was outside that range ({a.hex})",
                        }
                    )
        return bad

    def _link_targets(self) -> list[str]:
        """The default framing, its checksum, and the main service and characteristics."""
        fr = self.codec.framings[self.codec.default_framing]
        out = [f"framing:{fr.name}"]
        if getattr(fr, "checksum_known", False):
            out.append(f"checksum:{fr.name}")
        for ref in (fr.write_ref, fr.notify_ref):
            if ref:
                out.append(f"service:{ref.split('.')[0]}")
                out.append(f"char:{ref}")
        return list(dict.fromkeys(out))

    # --- the checks

    async def check_version(self, command: str, check: str) -> CheckResult:
        cmd = self.codec.commands.get(command)
        if cmd is None:
            return self._skip(check, command, f"the spec has no {command} command")
        mark = self._mark()
        try:
            res = await self.session.request(command, wait=REQUEST_WAIT)
        except BleError as e:
            return self._done(check, command, "no-answer", f"read failed: {e}", mark)
        answers = [a for a in res.answers if a.command == command]
        if not answers:
            return self._done(check, command, "no-answer", "the read returned nothing", mark, res)
        text = next(iter(answers[0].values.values()), None)
        if not isinstance(text, str) or not text.strip() or not text.isprintable():
            conflict = {
                "spec": "UTF-8 text (a version string)",
                "band": f"{answers[0].hex} is not printable text",
            }
            return self._done(
                check, command, "conflict", "the value is not printable text", mark, res,
                conflicts=[conflict],
            )  # fmt: skip
        svc, _, _ = cmd["characteristic"].partition(".")
        targets, observed = field_targets(cmd, "response")
        targets = [
            f"command:{command}",
            *targets,
            f"service:{svc}",
            f"char:{cmd['characteristic']}",
        ]
        return self._done(
            check,
            command,
            "verified",
            # the text itself is device-provided: kept out of reports and JSON on purpose
            f"read a printable version string of {len(text)} character(s)",
            mark,
            res,
            targets=targets,
            observed=observed,
        )

    async def check_battery(self) -> CheckResult:
        cmd = self.codec.commands.get("battery")
        if cmd is None:
            return self._skip("battery", "battery", "the spec has no battery command")
        mark = self._mark()
        try:
            res = await self.session.request("battery", wait=REQUEST_WAIT)
        except BleError as e:
            return self._done("battery", "battery", "no-answer", f"request failed: {e}", mark)
        answers = [a for a in res.answers if a.command == "battery"]
        if not answers:
            return self._done(
                "battery", "battery", "no-answer", "no battery answer arrived", mark, res
            )
        bad = self._ranges(cmd, answers)
        if bad:
            return self._done(
                "battery", "battery", "conflict", "conflict: a value is out of range", mark, res,
                conflicts=bad,
            )  # fmt: skip
        values = answers[0].values
        targets, observed = field_targets(cmd, "response")
        inconclusive: list[str] = []
        level = values.get("level")
        detail = f"battery {level}%, charging={values.get('charging')}"
        if isinstance(level, int) and level <= BATTERY_SMALL_SCALE:
            target = "field:battery.response.level"
            targets = [t for t in targets if t != target]
            inconclusive.append(
                f"{target}: level {level} is also a valid reading on a 0-{BATTERY_SMALL_SCALE} "
                "scale; the spec records that sources disagree, so the level is not upgraded "
                "(try again with a battery above 8%)"
            )
        targets = ["command:battery", *targets, *self._link_targets()]
        return self._done(
            "battery", "battery", "verified", detail, mark, res,
            targets=targets, observed=observed, inconclusive=inconclusive,
        )  # fmt: skip

    async def check_set_time(self) -> CheckResult:
        cmd = self.codec.commands.get("set_time")
        if cmd is None:
            return self._skip("set_time", "set_time", "the spec has no set_time command")
        values = request_values(self.codec, "set_time")
        if values is None:
            return self._skip("set_time", "set_time", "the spec has no set_time example to send")
        now = datetime.now()  # local wall-clock time
        sent = {
            "year": now.year - 2000, "month": now.month, "day": now.day,
            "hour": now.hour, "minute": now.minute, "second": now.second,
        }  # fmt: skip
        values.update({k: v for k, v in sent.items() if k in values})
        mark = self._mark()
        try:
            res = await self.session.request("set_time", values, wait=REQUEST_WAIT)
        except BleError as e:
            return self._done("set_time", "set_time", "no-answer", f"request failed: {e}", mark)
        answers = [a for a in res.answers if a.command == "set_time"]
        notes = [
            "local wall-clock time was sent; the spec's time-zone question stays unknown",
        ]
        unknown_in = [
            f["name"] for f in layout_fields(cmd, "request") if f.get("confidence") == "unknown"
        ]
        if unknown_in:
            notes.append(
                f"{', '.join(unknown_in)}: sent the value the spec's example uses "
                "(confidence unknown), not upgraded"
            )
        if not answers:
            return self._done(
                "set_time",
                "set_time",
                "no-answer",
                "no set_time answer arrived",
                mark,
                res,
                notes=notes,
            )
        targets, observed = field_targets(cmd, "request", only=set(sent))
        observed += [
            f"field:set_time.response.{k}: answered, meaning not proven" for k in answers[0].values
        ]
        observed += [f"field:set_time.request.{n}: sent unproven value" for n in unknown_in]
        return self._done(
            "set_time", "set_time", "verified", "the band answered the time sync", mark, res,
            targets=["command:set_time", *targets], observed=observed, notes=notes,
        )  # fmt: skip

    async def check_heart_rate(self) -> list[CheckResult]:
        codec = self.codec
        want_hr = lambda v: v.get("data_type") == "heart_rate"  # noqa: E731
        start = (
            request_values(codec, "realtime_start", want_hr)
            if "realtime_start" in codec.commands
            else None
        )
        stop = (
            request_values(codec, "realtime_stop", want_hr)
            if "realtime_stop" in codec.commands
            else None
        )
        if start is None or stop is None:
            why = "the spec has no heart-rate example for realtime_start / realtime_stop"
            return [self._skip("realtime_heart_rate", "realtime_start", why)]
        keep = (
            request_values(codec, "realtime_keepalive")
            if "realtime_keepalive" in codec.commands
            else None
        )
        cmd = codec.commands["realtime_start"]
        mark, first = self._mark(), len(self.heard)

        def readings() -> list[Answer]:
            return [
                a for a in self.heard[first:]
                if a.command == "realtime_start" and a.values.get("data_type") == start["data_type"]
            ]  # fmt: skip

        def after_warmup() -> list[int]:
            vals = [int(a.values.get("value", 0)) for a in readings()]
            while vals and vals[0] == 0:
                vals.pop(0)  # leading zeros are the warm-up
            return vals

        stop_mark = None
        late: list[Answer] = []
        try:
            await self.session.request("realtime_start", start, wait=0)
            deadline = last_keep = time.monotonic()
            deadline += HR_WINDOW_S
            while time.monotonic() < deadline and len(after_warmup()) < HR_MIN_ANSWERS:
                if not self.session.state.get("connected"):
                    break
                if keep is not None and time.monotonic() - last_keep >= KEEPALIVE_S:
                    last_keep = time.monotonic()
                    await self.session.request("realtime_keepalive", keep, wait=0)
                await asyncio.sleep(0.1)
        finally:
            stop_mark = self._mark()
            if self.session.state.get("connected"):
                await self.session.request("realtime_stop", stop, wait=0)
        vals = after_warmup()
        lo, hi = HR_PLAUSIBLE
        plausible = [v for v in vals if lo <= v <= hi]
        out_of_range = [v for v in vals if v and not lo <= v <= hi]
        notes = []
        if keep is not None:
            notes.append(
                f"realtime_keepalive sent every {KEEPALIVE_S:g} s (the period is not in the spec)"
            )
        res: CheckResult
        if not readings():
            res = self._done(
                "realtime_heart_rate",
                "realtime_start",
                "no-answer",
                f"no live answer within {HR_WINDOW_S:g} s",
                mark,
                notes=notes,
            )
        elif out_of_range:
            conflict = {
                "spec": f"value is a heart rate in bpm (plausible {lo}..{hi} on a worn band)",
                "band": (
                    "no plausible heart rate: every reading was below the plausible "
                    "range; is the band worn?"
                    if all(v < lo for v in out_of_range) and not plausible
                    else "a reading outside the plausible range arrived"
                ),
            }
            res = self._done(
                "realtime_heart_rate",
                "realtime_start",
                "conflict",
                f"conflict: {conflict['band']}",
                mark,
                conflicts=[conflict],
                notes=notes,
            )
        elif len(plausible) < HR_MIN_ANSWERS:
            why = (
                "only zero readings arrived (warm-up, or the band is not worn)"
                if not vals
                else f"fewer than {HR_MIN_ANSWERS} readings within {HR_WINDOW_S:g} s"
            )
            res = self._done(
                "realtime_heart_rate", "realtime_start", "no-answer", why, mark, notes=notes
            )
        else:
            ok = [a for a in readings() if a.values.get("error_code") == "ok"]
            t1, o1 = field_targets(cmd, "request")
            t2, o2 = field_targets(cmd, "response")
            if not ok:
                t2 = []
            res = self._done(
                "realtime_heart_rate", "realtime_start", "verified",
                f"{len(plausible)} live readings within {lo}..{hi} bpm",
                mark, targets=["command:realtime_start", *t1, *t2], observed=o1 + o2, notes=notes,
            )  # fmt: skip
        res.evidence = self._evidence(mark)
        results = [res]
        stop_cmd = codec.commands["realtime_stop"]
        if res.status != "verified":
            results.append(
                self._skip(
                    "realtime_stop",
                    "realtime_stop",
                    "no live measurement was proven running, so a stop cannot be judged",
                )
            )
            return results
        if self.session.state.get("connected"):
            await asyncio.sleep(STOP_SETTLE_S)
            settled = len(self.heard)
            await asyncio.sleep(STOP_WINDOW_S)
            late = [
                a
                for a in self.heard[settled:]
                if a.command == "realtime_start" and a.values.get("data_type") == start["data_type"]
            ]
        t3, o3 = field_targets(stop_cmd, "request")
        if late:
            conflict = {
                "spec": "realtime_stop ends the live measurement (no more answers)",
                "band": f"{len(late)} live answer(s) still arrived {STOP_WINDOW_S:g} s "
                "after the stop",
            }
            results.append(
                self._done(
                    "realtime_stop",
                    "realtime_stop",
                    "conflict",
                    f"conflict: {conflict['band']}",
                    stop_mark,
                    conflicts=[conflict],
                )
            )
        elif not self.session.state.get("connected"):
            results.append(
                self._done(
                    "realtime_stop",
                    "realtime_stop",
                    "no-answer",
                    "the link dropped before the stop could be judged",
                    stop_mark,
                )
            )
        else:
            results.append(
                self._done(
                    "realtime_stop",
                    "realtime_stop",
                    "verified",
                    f"no live answer for {STOP_WINDOW_S:g} s after the stop",
                    stop_mark,
                    targets=["command:realtime_stop", *t3],
                    observed=o3,
                )  # fmt: skip
            )
        return results

    async def check_steps(self) -> CheckResult:
        cmd = self.codec.commands.get("steps_history")
        if cmd is None:
            return self._skip("steps", "steps_history", "the spec has no steps_history command")
        values = request_values(self.codec, "steps_history")
        if values is None:
            return self._skip("steps", "steps_history", "the spec has no steps_history example")
        values = {**values, "day_offset": 0}  # the spec: 0 is today
        mark = self._mark()
        try:
            res = await self.session.request("steps_history", values, wait=HISTORY_WAIT)
        except BleError as e:
            return self._done("steps", "steps_history", "no-answer", f"request failed: {e}", mark)
        broken = [a for a in res.answers if a.note and "assembly:" in a.note]
        if broken:
            conflict = {
                "spec": "an answer is a header packet then one slot packet per slot, in order",
                "band": broken[0].note or "",
            }
            return self._done(
                "steps",
                "steps_history",
                "conflict",
                f"conflict: {conflict['band']}",
                mark,
                res,
                conflicts=[conflict],
            )
        if not res.complete:
            return self._done(
                "steps",
                "steps_history",
                "no-answer",
                f"incomplete answer ({len(res.answers)} packet(s))",
                mark,
                res,
            )
        bad = self._ranges(cmd, res.answers)
        if bad:
            return self._done(
                "steps",
                "steps_history",
                "conflict",
                "conflict: a value is out of range",
                mark,
                res,
                conflicts=bad,
            )
        targets, observed = field_targets(cmd, "request")
        kinds = {a.kind for a in res.answers if a.kind}
        for kind in [p["kind"] for p in (cmd.get("response") or {}).get("packets", [])]:
            if kind in kinds:
                t, o = field_targets(cmd, "response", kind)
                targets += t
                observed += o
        slots = sum(1 for a in res.answers if a.kind == "slot")
        detail = (
            "the band reported no step data for today"
            if "no_data" in kinds
            else f"complete answer with {slots} slot packet(s)"
        )
        return self._done(
            "steps", "steps_history", "verified", detail, mark, res,
            targets=["command:steps_history", *targets], observed=observed,
        )  # fmt: skip

    async def check_generic(self, name: str) -> CheckResult:
        cmd = self.codec.commands[name]
        check = name
        if name in SKIP_REASONS:
            return self._skip(check, name, SKIP_REASONS[name])
        if cmd.get("direction") == "device-to-app":
            return self._skip(check, name, "a notification from the device; nothing to send")
        if (cmd.get("response") or {}).get("none"):
            return self._skip(check, name, NO_ANSWER_REASON)
        values = request_values(self.codec, name, lambda v: v.get("action") != "write")
        if values is None:
            return self._skip(
                check, name, "the spec has only write examples or none (read-only commands only)"
            )
        mark = self._mark()
        try:
            res = await self.session.request(name, values, wait=HISTORY_WAIT)
        except BleError as e:
            return self._done(check, name, "no-answer", f"request failed: {e}", mark)
        broken = [a for a in res.answers if a.note and "assembly:" in a.note]
        if broken:
            conflict = {
                "spec": "the packets of one answer arrive complete and in order",
                "band": broken[0].note or "",
            }
            return self._done(
                check,
                name,
                "conflict",
                f"conflict: {conflict['band']}",
                mark,
                res,
                conflicts=[conflict],
            )
        mine = [a for a in res.answers if a.command == name]
        if not res.complete or not mine:
            return self._done(
                check, name, "no-answer", "no complete answer arrived in time", mark, res
            )
        bad = self._ranges(cmd, mine)
        if bad:
            return self._done(
                check,
                name,
                "conflict",
                "conflict: a value is out of range",
                mark,
                res,
                conflicts=bad,
            )
        return self._done(
            check, name, "verified", "sent the spec's example request; the answer decodes",
            mark, res, targets=[f"command:{name}"],
            notes=["command-level only: fields of this answer are not individually upgraded"],
        )  # fmt: skip

    async def run(self) -> list[CheckResult]:
        results = [
            await self.check_version("firmware_version", "firmware_version"),
            await self.check_version("hardware_version", "hardware_version"),
            await self.check_battery(),
            await self.check_set_time(),
        ]
        results += await self.check_heart_rate()
        results.append(await self.check_steps())
        for name in list(self.codec.commands):
            if name not in DEDICATED:
                results.append(await self.check_generic(name))
        return results
