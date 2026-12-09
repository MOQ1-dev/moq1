"""Open-question probes for ``moq1 device verify``.

The spec records places where its sources disagree (conflicts C03 to C13) and a few open edge
cases. After the normal checks, ``moq1 device verify`` runs one small probe for each question the
real band can answer, over the same session, and reports what it saw under "Open questions".

A probe never edits ``device.yaml``: it only says what the answer would be and which spec edit
that answer would call for. Every byte a probe sends comes from the spec through the codec
(command ids, request examples, field ``const`` and ``range``, edge-case ``value``); nothing is
typed in here.

Statuses:

- ``settled``: the observation answers the question; ``spec_change`` says what to edit;
- ``likely``: the observation points one way, but it is a plausibility reading, not proof;
- ``unsettled``: not enough to tell (no data, or the evidence is mixed);
- ``needs-person``: a person must watch or handle the band (light, wrist);
- ``simulated``: the probe ran against the twin; the answer is the twin's own behaviour.
"""

from __future__ import annotations

import asyncio
import statistics
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from moq1.device.examples import request_values
from moq1.device.session import Answer, DeviceSession
from moq1.device.verify import HISTORY_WAIT, evidence_record, evidence_since

SIM_PREFIX = "simulated (the twin's own behaviour, not evidence): "
SIM_FALLBACK = "the packets were sent and the twin took them; judging the result needs a person"

BLINK_WAIT_S = 0.5  # the blink has no answer; this only lets the write go out
ERROR_CODE_WINDOW_S = 15.0  # how long heart rate runs while the band is off the wrist
ERROR_CODE_ENOUGH = 3  # stop early once this many non-ok codes were seen
KEEPALIVE_WATCH_S = 3.0  # how long to listen for an answer to one keep-alive
ERROR_FLAG_WAIT_S = 3.0  # how long to listen after the out-of-range request

# Physiology, not protocol: a resting HRV (RMSSD or SDNN) in milliseconds is roughly 10 to 150.
# Raw bytes whose median falls in this band are plausible as milliseconds as they are read.
HRV_MS_PLAUSIBLE = (10, 150)

# Physiology, not protocol: walking burns roughly 0.03 to 0.06 kcal per step, so the raw
# calories-per-step ratio shows the unit: about 0.03-0.06 when the raw value is kcal, 0.3-0.6
# when it is tenths of a kcal, and 30-60 when it is "small calories" (1/1000 kcal). The bands
# below are wide on purpose and leave the gaps between them as "cannot tell".
CALORIES_MIN_STEPS = 500  # fewer steps than this give a ratio too noisy to read
CALORIES_KCAL_MAX = 0.12
CALORIES_TENTH_KCAL = (0.3, 2.0)
CALORIES_SMALL_CAL = (10.0, 200.0)

PROMPT_BLINK = "Did the band's light flash? [y/n]"
PROMPT_OFF = "Take the band off and lay it on the table, then press Enter"
PROMPT_ON = "Put the band back on, then press Enter"

# question id -> (spec conflict id or None, the plain question)
QUESTIONS: dict[str, tuple[str | None, str]] = {
    "blink_byte": (None, "which command byte makes the band's light flash?"),
    "hrv_unit": ("C08", "what unit are the raw HRV history values in?"),
    "spo2_order": ("C12", "in each hourly SpO2 pair, which value comes first: lowest or highest?"),
    "calories_scale": ("C06, C13", "what unit are the step-history calories in?"),
    "steps_reserved_byte": ("C05", "does the band care about byte 5 of a step-history request?"),
    "realtime_error_codes": ("C03", "which error code does a live reading carry off the wrist?"),
    "keepalive_response": ("C04", "does the band answer a live-measurement keep-alive?"),
    "error_flag": (None, "does the band ever set the error flag on a command byte?"),
}


@dataclass
class ProbeResult:
    question: str
    conflict: str | None
    asks: str
    how: str
    status: str
    answer: str | None = None
    spec_change: str | None = None
    evidence: list[dict[str, Any]] = field(default_factory=list)
    health: bool = False  # its packets carry health data (real reports redact them)
    # Numbers from the wearer's body behind the answer (a median HRV, today's steps). Shown in
    # the terminal and in simulated reports; real reports redact them. Answers stay number-free.
    figures: str | None = None

    def to_dict(self, evidence: bool = False) -> dict[str, Any]:
        out: dict[str, Any] = {
            "question": self.question,
            "conflict": self.conflict,
            "asks": self.asks,
            "how": self.how,
            "status": self.status,
            "answer": self.answer,
            "spec_change": self.spec_change,
            "figures": self.figures,
        }
        if evidence:
            out["evidence"] = [dict(e) for e in self.evidence]
        return out


def hexbyte(n: int) -> str:
    return f"0x{n:02X}"


# ----------------------------------------------------------------------------- decision rules
# Pure functions: values in, (status, answer, spec_change, figures) out. ``answer`` holds no
# number from the wearer's body; those go in ``figures``. Unit-tested with made-up values.

Decision = tuple[str, str, str | None, str | None]


def hrv_decision(raw: list[int]) -> Decision:
    """HRV unit from the non-zero raw values (C08)."""
    values = [v for v in raw if v]
    if not values:
        return "unsettled", "no HRV data stored yet; wear the band for a few hours", None, None
    median = statistics.median(values)
    figures = f"median raw value {median:g} over {len(values)} values"
    lo, hi = HRV_MS_PLAUSIBLE
    if lo <= median <= hi:
        return (
            "likely",
            f"raw values look like milliseconds as read (median within {lo}-{hi})",
            "state the unit of hrv_history values as milliseconds, with no divisor",
            figures,
        )
    return (
        "likely",
        f"raw values are not plausible milliseconds (median outside {lo}-{hi}); the vendor's "
        "divide-by-10 reading is likelier",
        "give hrv_history values a divide-by-10 scale (shown value = raw / 10)",
        figures,
    )


def spo2_decision(pairs: list[tuple[int, int]], first_is_min: bool = True) -> Decision:
    """SpO2 pair order from (first, second) hourly pairs where both are non-zero (C12).

    ``first_is_min`` is what the spec currently says about the first value of a pair."""
    rising = sum(1 for a, b in pairs if a < b)
    falling = sum(1 for a, b in pairs if a > b)
    equal = len(pairs) - rising - falling
    if not pairs:
        return (
            "unsettled",
            "no SpO2 pairs with both values above zero; sleep with the band on",
            None,
            None,
        )
    if not rising and not falling:
        return (
            "unsettled",
            f"all {equal} pairs have equal values, so the order cannot be told",
            None,
            None,
        )
    if rising and falling:
        return (
            "unsettled",
            f"mixed order: {rising} pairs rise, {falling} fall, {equal} equal",
            None,
            None,
        )
    if rising:  # the first value is the lower one
        if first_is_min:
            return "settled", f"(min, max), as the spec says ({rising} pairs)", None, None
        return (
            "settled",
            f"(min, max), not as the spec says ({rising} pairs)",
            "swap min and max offsets in spo2_history hours",
            None,
        )
    if first_is_min:
        return (
            "settled",
            f"(max, min), as the vendor parser reads it ({falling} pairs)",
            "swap min and max offsets in spo2_history hours",
            None,
        )
    return "settled", f"(max, min), as the spec says ({falling} pairs)", None, None


def calories_decision(
    raw_calories: int, steps: int, flag: int | None, live_raw: int | None = None
) -> Decision:
    """Calories unit from a day's summed slot calories and steps (C06, C13)."""
    seen_flag = "flag not seen" if flag is None else f"flag was {flag}"
    live = (
        ""
        if live_raw is None
        else f"; live report raw calories {live_raw} next to slot sum {raw_calories}"
    )
    figures = f"{steps} steps, slot calories {raw_calories} raw{live}"
    if steps < CALORIES_MIN_STEPS:
        return (
            "unsettled",
            f"fewer than {CALORIES_MIN_STEPS} steps today; walk a few hundred steps first "
            f"({seen_flag})",
            None,
            figures,
        )
    if raw_calories == 0:  # a ratio of 0 would read as "kcal"; zero says nothing about the unit
        return (
            "unsettled",
            f"steps were counted but slot calories are all zero ({seen_flag})",
            None,
            figures,
        )
    ratio = raw_calories / steps
    figures += f", {ratio:.2f} raw per step"
    if ratio < CALORIES_KCAL_MAX:
        return (
            "likely",
            f"kcal as read (under {CALORIES_KCAL_MAX} raw per step, {seen_flag})",
            "keep the unit kcal for step-history slot calories, with no scale",
            figures,
        )
    if CALORIES_TENTH_KCAL[0] <= ratio <= CALORIES_TENTH_KCAL[1]:
        lo, hi = CALORIES_TENTH_KCAL
        return (
            "likely",
            f"units of 0.1 kcal ({lo}-{hi} raw per step, {seen_flag}); matches the x10 / 0.1 "
            "scale family",
            "give step-history slot calories a scale of 0.1 (unit kcal)",
            figures,
        )
    if CALORIES_SMALL_CAL[0] <= ratio <= CALORIES_SMALL_CAL[1]:
        lo, hi = CALORIES_SMALL_CAL
        return (
            "likely",
            f'small calories, the vendor\'s "calorie" ({lo:g}-{hi:g} raw per step, {seen_flag})',
            "give step-history slot calories a scale of 0.001 (small calories to kcal)",
            figures,
        )
    return "unsettled", f"the calories per step fit no known unit ({seen_flag})", None, figures


# ----------------------------------------------------------------------------- the prober


class Prober:
    """Runs the open-question probes over one connected ``DeviceSession``.

    ``person`` is a callable that shows a prompt and returns the typed answer; None means no
    person is present. ``heard`` is the list of every decoded answer so far (the Verifier's).
    """

    def __init__(
        self,
        session: DeviceSession,
        heard: list[Answer] | None = None,
        person: Callable[[str], str] | None = None,
    ):
        self.session = session
        self.codec = session.codec
        self.simulated = session.simulated
        self.person = person
        self.heard: list[Answer] = heard if heard is not None else []
        if heard is None:
            session.on_answer(self.heard.append)

    # --- plumbing

    def _mark(self) -> int:
        return len(self.session.log)

    async def _ask(self, prompt: str) -> str:
        assert self.person is not None
        return str(await asyncio.to_thread(self.person, prompt))

    def _result(
        self,
        question: str,
        status: str,
        answer: str | None,
        how: str,
        *,
        spec_change: str | None = None,
        evidence: list[dict[str, Any]] | None = None,
        health: bool = False,
        figures: str | None = None,
    ) -> ProbeResult:
        conflict, asks = QUESTIONS[question]
        if self.simulated:
            status = "simulated"
            answer = SIM_PREFIX + (answer or SIM_FALLBACK)
            spec_change = None
        return ProbeResult(
            question, conflict, asks, how, status, answer, spec_change, evidence or [], health,
            figures,
        )  # fmt: skip

    def _missing(self, question: str, command: str) -> ProbeResult:
        conflict, asks = QUESTIONS[question]
        return ProbeResult(
            question,
            conflict,
            asks,
            f"would send {command}",
            "unsettled",
            f"the spec has no {command} command",
        )

    def _connected(self) -> bool:
        return bool(self.session.state.get("connected"))

    def _default_notify(self) -> str:
        return self.codec.notify_uuid(self.codec.framings[self.codec.default_framing])

    def _enum_map(self, command: str, section: str, name: str) -> dict[int, str]:
        f = self.codec.field_spec(command, section, name)
        return {int(k): str(v) for k, v in (f.get("values") or {}).items()}

    def _send_text(self, command: str, values: dict[str, Any] | None) -> str:
        fields = " ".join(f"{k}={v}" for k, v in (values or {}).items())
        return f"moq1 device send {command} {fields}".rstrip()

    async def run(self) -> list[ProbeResult]:
        steps: list[tuple[str, Callable[[], Any]]] = [
            ("blink_byte", self.blink_byte),
            ("hrv_unit", self.hrv_unit),
            ("spo2_order", self.spo2_order),
            ("calories_scale", self.calories_scale),
            ("steps_reserved_byte", self.steps_reserved_byte),
            ("realtime_error_codes", self.realtime_error_codes),
            ("keepalive_response", self.keepalive_response),
            ("error_flag", self.error_flag),  # last: it reads the log of every probe before it
        ]
        out: list[ProbeResult] = []
        for question, probe in steps:
            try:
                out.append(await probe())
            except Exception as e:  # a probe must never stop verify; say what went wrong
                conflict, asks = QUESTIONS[question]
                out.append(
                    ProbeResult(
                        question, conflict, asks, "the probe did not finish", "unsettled",
                        f"the probe stopped early: {type(e).__name__}: {e}",
                    )
                )  # fmt: skip
        return out

    # --- 1. blink byte

    async def blink_byte(self) -> ProbeResult:
        q = "blink_byte"
        cmd = self.codec.commands.get("blink")
        if cmd is None:
            return self._missing(q, "blink")
        spec_id = cmd["id"]
        alts = [v for v in self.codec.edge_case_values("blink", "command byte") if v != spec_id]
        if not alts:
            return self._result(
                q, "unsettled", "the spec records no other command byte for blink", "none"
            )
        alt = alts[0]
        s, x = hexbyte(spec_id), hexbyte(alt)
        spec_bytes = self.codec.encode_request("blink")
        alt_bytes = self.codec.encode_request("blink", command_id=alt)
        send_spec = self._send_text("blink", None)
        send_alt = f"moq1 device send --hex {alt_bytes.hex()}"
        how = (
            f"sends blink with the spec's command byte {s}, then with {x} (the alternative the "
            "API notes list), and asks a person whether the light flashed after each. by hand: "
            f"`{send_spec}` then `{send_alt}`, watching the light."
        )
        if self.person is None and not self.simulated:
            return self._result(q, "needs-person", None, how)  # the host cannot see a light
        mark = self._mark()
        await self.session.request("blink", wait=BLINK_WAIT_S)
        worked: dict[int, bool] = {}
        if self.person is not None:
            worked[spec_id] = await self._flashed(f"Sent blink {s} ({spec_bytes.hex()}).")
        await self.session.send_raw(alt_bytes, wait=BLINK_WAIT_S)
        if self.person is not None:
            worked[alt] = await self._flashed(f"Sent blink {x} ({alt_bytes.hex()}).")
        kw: dict[str, Any] = {"evidence": evidence_since(self.session, mark)}
        if self.person is None:
            return self._result(q, "needs-person", None, how, **kw)
        if worked[spec_id] and worked[alt]:
            return self._result(
                q, "settled", f"the light flashed for both {s} and {x}", how,
                spec_change=f"record that blink also answers to {x}; keep {s}", **kw,
            )  # fmt: skip
        if worked[spec_id]:
            return self._result(
                q, "settled", f"only {s} works; {x} does nothing", how,
                spec_change=f"keep {s} as the blink id and mark {x} as not accepted", **kw,
            )  # fmt: skip
        if worked[alt]:
            return self._result(
                q, "settled", f"only {x} works; {s} does nothing", how,
                spec_change=f"change the blink command id to {x}", **kw,
            )  # fmt: skip
        return self._result(
            q, "unsettled",
            f"no flash for either {s} or {x} (the band may be asleep, or blink needs another form)",
            how, **kw,
        )  # fmt: skip

    async def _flashed(self, what: str) -> bool:
        reply = await self._ask(f"{what} {PROMPT_BLINK}")
        return reply.strip().lower().startswith("y")

    # --- 2. HRV unit

    async def hrv_unit(self) -> ProbeResult:
        q, command = "hrv_unit", "hrv_history"
        if command not in self.codec.commands:
            return self._missing(q, command)
        how = "reads hrv_history for today and looks at the median of the non-zero raw values."
        values = request_values(self.codec, command)
        if values is None:
            return self._result(q, "unsettled", "the spec has no hrv_history example to send", how)
        mark = self._mark()
        res = await self.session.request(command, values, wait=HISTORY_WAIT)
        raw = [
            int(v)
            for a in res.answers
            for v in (a.values.get("values") or [])
            if isinstance(v, int) and v
        ]
        status, answer, change, figures = hrv_decision(raw)
        return self._result(
            q, status, answer, how, spec_change=change,
            evidence=evidence_since(self.session, mark), health=True, figures=figures,
        )  # fmt: skip

    # --- 3. SpO2 pair order

    async def spo2_order(self) -> ProbeResult:
        q, command = "spo2_order", "spo2_history"
        if command not in self.codec.commands:
            return self._missing(q, command)
        how = "reads spo2_history and compares the two values of every hourly pair."
        values = request_values(self.codec, command)
        if values is None:
            return self._result(q, "unsettled", "the spec has no spo2_history example to send", how)
        blocks = self.codec.field_spec(command, "response", "blocks")
        hours = next(f for f in blocks["fields"] if f["name"] == "hours")
        first, second = (f["name"] for f in sorted(hours["fields"], key=lambda f: f["offset"]))
        mark = self._mark()
        res = await self.session.request(command, values, wait=HISTORY_WAIT)
        pairs = [
            (h[first], h[second])
            for a in res.answers
            for b in (a.values.get("blocks") or [])
            for h in (b.get("hours") or [])
            if h.get(first) and h.get(second)
        ]
        status, answer, change, _ = spo2_decision(pairs, first_is_min=first == "min")
        return self._result(
            q, status, answer, how, spec_change=change,
            evidence=evidence_since(self.session, mark), health=True,
        )  # fmt: skip

    # --- 4. calories scale

    def _live_calories_raw(self) -> int | None:
        """Raw calories of the last live_activity report heard during the whole run."""
        notif = self.codec.notifications.get("device_report")
        if notif is None:
            return None
        for a in reversed(self.heard):
            if a.command == "device_report" and a.kind == "live_activity":
                value = a.values.get("calories")
                if not isinstance(value, int | float):
                    return None
                f = self.codec.field_spec("device_report", "response", "calories", "live_activity")
                return round(value / f.get("scale", 1))
        return None

    async def calories_scale(self) -> ProbeResult:
        q, command = "calories_scale", "steps_history"
        if command not in self.codec.commands:
            return self._missing(q, command)
        how = (
            "reads today's step history, sums the slot calories and steps, notes the header's "
            "calorie_scale_flag and compares the calories per step with what walking burns."
        )
        values = request_values(self.codec, command)
        if values is None:
            return self._result(
                q, "unsettled", "the spec has no steps_history example to send", how
            )
        mark = self._mark()
        res = await self.session.request(command, {**values, "day_offset": 0}, wait=HISTORY_WAIT)
        slots = [a for a in res.answers if a.kind == "slot"]
        header = next((a for a in res.answers if a.kind == "header"), None)
        flag = None
        if header is not None and header.values.get("calorie_scale_flag") is not None:
            flag = int(bool(header.values["calorie_scale_flag"]))
        calories = sum(int(a.values.get("calories", 0)) for a in slots)
        steps = sum(int(a.values.get("steps", 0)) for a in slots)
        status, answer, change, figures = calories_decision(
            calories, steps, flag, self._live_calories_raw()
        )
        return self._result(
            q, status, answer, how, spec_change=change,
            evidence=evidence_since(self.session, mark), health=True, figures=figures,
        )  # fmt: skip

    # --- 5. reserved byte of the steps request

    async def steps_reserved_byte(self) -> ProbeResult:
        q, command = "steps_reserved_byte", "steps_history"
        cmd = self.codec.commands.get(command)
        if cmd is None:
            return self._missing(q, command)
        conflict_id = QUESTIONS[q][0]
        fld = next(
            (
                f
                for f in (cmd.get("request") or {}).get("fields", [])
                if (f.get("conflict") or {}).get("id") == conflict_id
            ),
            None,
        )
        how = (
            "sends the step-history request twice for today, once with the spec's value of the "
            "reserved byte and once with the vendor app's value, and compares the answers."
        )
        if fld is None or "const" not in fld:
            return self._result(
                q, "unsettled", "the spec has no reserved request byte to vary", how
            )
        alts = [
            v for v in self.codec.edge_case_values(command, "reserved byte 5") if v != fld["const"]
        ]
        values = request_values(self.codec, command)
        if not alts or values is None:
            return self._result(
                q, "unsettled", "the spec records no other value for that byte, or no example", how
            )
        spec_value, alt = fld["const"], alts[0]
        mark = self._mark()
        answered: dict[int, list[str] | None] = {}
        for byte in (spec_value, alt):
            res = await self.session.request(
                command, {**values, "day_offset": 0, fld["name"]: byte}, wait=HISTORY_WAIT
            )
            answered[byte] = [a.hex for a in res.answers] if res.complete and res.answers else None
        evidence = evidence_since(self.session, mark)
        a, b = answered[spec_value], answered[alt]
        kw: dict[str, Any] = {"evidence": evidence, "health": True}
        name, sv, av = fld["name"], hexbyte(spec_value), hexbyte(alt)
        if a and b:
            if a == b:
                return self._result(
                    q, "settled", f"the band ignores byte 5: {sv} and {av} give one answer", how,
                    spec_change=f"document {name} as ignored: either value works", **kw,
                )  # fmt: skip
            return self._result(
                q, "unsettled",
                "both values got an answer, but the answers differ (today's data may have "
                "changed between the two reads); repeat while at rest",
                how, **kw,
            )  # fmt: skip
        if a:
            return self._result(
                q, "settled", f"only byte 5 = {sv} gets an answer", how,
                spec_change=f"keep {name} const {sv}; mark {av} as not accepted", **kw,
            )  # fmt: skip
        if b:
            return self._result(
                q, "settled", f"only byte 5 = {av} gets an answer", how,
                spec_change=f"change {name} const to {av}", **kw,
            )  # fmt: skip
        return self._result(q, "unsettled", "neither value got a complete answer", how, **kw)

    # --- 6. error codes off the wrist

    def _heart_rate_values(self) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
        want_hr = lambda v: v.get("data_type") == "heart_rate"  # noqa: E731
        start = request_values(self.codec, "realtime_start", want_hr)
        stop = (
            request_values(self.codec, "realtime_stop", want_hr)
            if "realtime_stop" in self.codec.commands
            else None
        )
        return start, stop

    async def realtime_error_codes(self) -> ProbeResult:
        q = "realtime_error_codes"
        if "realtime_start" not in self.codec.commands:
            return self._missing(q, "realtime_start")
        start, stop = self._heart_rate_values()
        how = (
            "with the band off the wrist, starts heart rate, collects the error_code of the "
            f"answers for up to {ERROR_CODE_WINDOW_S:g} s, then stops."
        )
        if start is None or stop is None:
            return self._result(
                q, "unsettled",
                "the spec has no heart-rate example for realtime_start / realtime_stop", how,
            )  # fmt: skip
        if self.person is None and not self.simulated:
            by_hand = (
                f"take the band off, run `{self._send_text('realtime_start', start)}`, read the "
                f"error_code of each answer, then `{self._send_text('realtime_stop', stop)}`."
            )
            return self._result(q, "needs-person", None, f"{how} {by_hand}")
        if self.person is not None:
            await self._ask(PROMPT_OFF)
        mark, first = self._mark(), len(self.heard)

        def readings() -> list[Answer]:
            return [
                a for a in self.heard[first:]
                if a.command == "realtime_start" and a.values.get("data_type") == start["data_type"]
            ]  # fmt: skip

        def errors() -> int:
            return sum(1 for a in readings() if a.values.get("error_code") != "ok")

        try:
            await self.session.request("realtime_start", start, wait=0)
            deadline = time.monotonic() + ERROR_CODE_WINDOW_S
            while time.monotonic() < deadline and errors() < ERROR_CODE_ENOUGH:
                if not self._connected():
                    break
                await asyncio.sleep(0.1)
        finally:
            if self._connected():
                await self.session.request("realtime_stop", stop, wait=0)
        if self.person is not None:
            await self._ask(PROMPT_ON)
        evidence = evidence_since(self.session, mark)
        codes = self._enum_map("realtime_start", "response", "error_code")
        raw_of = {name: raw for raw, name in codes.items()}
        seen: dict[str, int] = {}
        for a in readings():
            code = a.values.get("error_code")
            key = code if isinstance(code, str) else f"unknown_{code}"
            seen[key] = seen.get(key, 0) + 1
        listing = ", ".join(
            f"{k} (raw {raw_of.get(k, k.removeprefix('unknown_'))}) x{n}" for k, n in seen.items()
        )
        problems = {k for k in seen if k != "ok"}
        if not seen:
            status, answer, change = "unsettled", "no live answer arrived off the wrist", None
        elif not problems:
            status, answer, change = (
                "unsettled",
                f"only ok was reported ({listing}); the band may still have thought it was worn",
                None,
            )
        elif problems == {"not_worn"}:
            status, answer = "settled", f"{raw_of['not_worn']} means not worn (seen: {listing})"
            change = (
                f"confirm error_code value {raw_of['not_worn']} as not_worn: seen on a band lying "
                "off the wrist"
            )
        else:
            status, answer = "settled", f"off the wrist the band reported: {listing}"
            change = "describe these error_code values in the spec's table"
        return self._result(
            q, status, answer, how, spec_change=change, evidence=evidence, health=True
        )

    # --- 7. keep-alive response

    def _packets_with_command_byte(self, mark: int, byte: int) -> list[dict[str, Any]]:
        notify = self._default_notify()
        out = []
        for r in self.session.log[mark:]:
            if r.get("type") != "packet" or r.get("dir") != "notify" or r.get("char") != notify:
                continue
            hexes = str(r.get("hex", "")).split()
            if hexes and int(hexes[0], 16) == byte:
                out.append(r)
        return out

    async def keepalive_response(self) -> ProbeResult:
        q = "keepalive_response"
        cmd = self.codec.commands.get("realtime_keepalive")
        if cmd is None:
            return self._missing(q, "realtime_keepalive")
        how = (
            f"sends realtime_keepalive and listens for {KEEPALIVE_WATCH_S:g} s for any packet "
            "with the keep-alive command byte, first with nothing running, then while a heart-rate "
            "measurement runs."
        )
        keep = request_values(self.codec, "realtime_keepalive")
        if keep is None:
            return self._result(q, "unsettled", "the spec has no keep-alive example to send", how)
        kid = cmd["id"]
        mark = self._mark()
        await self.session.request("realtime_keepalive", keep, wait=0)
        await asyncio.sleep(KEEPALIVE_WATCH_S)
        idle = self._packets_with_command_byte(mark, kid)
        start, stop = self._heart_rate_values()
        running: list[dict[str, Any]] | None = None
        if start is not None and stop is not None and "realtime_start" in self.codec.commands:
            mark_b = self._mark()
            try:
                await self.session.request("realtime_start", start, wait=0)
                await self.session.request("realtime_keepalive", keep, wait=0)
                await asyncio.sleep(KEEPALIVE_WATCH_S)
            finally:
                if self._connected():
                    await self.session.request("realtime_stop", stop, wait=0)
            running = self._packets_with_command_byte(mark_b, kid)
        evidence = evidence_since(self.session, mark)
        n_idle, n_run = len(idle), len(running or [])
        if n_idle or n_run:
            return self._result(
                q, "settled",
                f"the band answers a keep-alive ({n_idle} packet(s) idle, {n_run} while measuring)",
                how,
                spec_change="add a response with the observed layout (heart rate at byte 1 per the "
                "vendor parser) after checking the capture",
                evidence=evidence, health=True,
            )  # fmt: skip
        if running is None:
            return self._result(
                q, "likely",
                "no answer to a keep-alive with nothing running (the measuring case was not "
                "tried: the spec has no heart-rate example)",
                how, evidence=evidence,
            )  # fmt: skip
        return self._result(
            q, "settled", "no answer to a keep-alive, as the spec says", how, evidence=evidence
        )

    # --- 8. error flag

    def _error_mask(self) -> int | None:
        flag = self.codec.framings[self.codec.default_framing].spec.get("error_flag") or {}
        return int(flag["mask"]) if "mask" in flag else None

    def _command_name(self, cid: int) -> str:
        default = self.codec.default_framing
        for c in self.codec.commands.values():
            if c.get("id") == cid and c.get("framing", default) == default:
                return str(c["name"])
        return f"unknown command {hexbyte(cid)}"

    async def error_flag(self) -> ProbeResult:
        q, command = "error_flag", "steps_history"
        mask = self._error_mask()
        how = (
            "looks through every packet of this run for a command byte with the error-flag bit "
            "set, then sends a step-history request one day past the spec's range and watches "
            f"{ERROR_FLAG_WAIT_S:g} s."
        )
        if mask is None:
            return self._result(q, "unsettled", "the spec gives no error flag mask", how)
        if command not in self.codec.commands:
            return self._missing(q, command)
        fld = self.codec.field_spec(command, "request", "day_offset")
        values = request_values(self.codec, command)
        if "range" not in fld or values is None:
            return self._result(
                q, "unsettled", "the spec gives no range to step outside, or no example", how
            )
        mark = self._mark()
        await self.session.request(
            command,
            {**values, "day_offset": int(fld["range"][1]) + 1},
            wait=ERROR_FLAG_WAIT_S,
            check_ranges=False,
        )
        notify = self._default_notify()
        flagged = []
        for i, r in enumerate(self.session.log):
            if r.get("type") != "packet" or r.get("dir") != "notify" or r.get("char") != notify:
                continue
            hexes = str(r.get("hex", "")).split()
            if hexes and int(hexes[0], 16) & mask:
                flagged.append((i, r))
        evidence = [evidence_record(r) for i, r in flagged if i < mark] + evidence_since(
            self.session, mark
        )
        if not flagged:
            return self._result(
                q, "unsettled",
                "the flag never appeared, even after an out-of-range request", how,
                evidence=evidence, health=True,
            )  # fmt: skip
        found = []
        for _, r in flagged:
            cid = int(str(r["hex"]).split()[0], 16) & ~mask & 0xFF
            found.append(f"{self._command_name(cid)} ({r['hex']})")
        return self._result(
            q, "settled", "the flag appeared on: " + "; ".join(dict.fromkeys(found)), how,
            spec_change="document the error payload", evidence=evidence, health=True,
        )  # fmt: skip
