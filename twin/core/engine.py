"""The twin engine: dispatch writes, build answers, run streams.

Handlers are registered by command NAME and return field VALUES, never bytes:
- ``None``: no answer;
- ``dict``: one answer packet (field name -> value);
- ``list[tuple[str, dict]]``: a multi-packet answer as ``(packet kind, values)``.
The codec turns values into bytes using the spec's layouts, consts and match values.
"""

from __future__ import annotations

import calendar
import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from typing import Any

from moq1.core.codec import (
    Codec,
    CodecError,
    Framing,
    FramingError,
    LengthPrefixedFraming,
    UnknownCommand,
)
from moq1.core.packetlog import PacketLog, PacketRecord
from moq1.core.state import (
    HR_SLOT_MINUTES,
    HRV_SLOT_MINUTES,
    STRESS_SLOT_MINUTES,
    TEMP_SLOT_MINUTES,
    DeviceState,
    LiveMeasurement,
    temp_to_raw,
)

log = logging.getLogger("moq1.twin")

_EPOCH = date(1970, 1, 1)

# Live data types whose answer layout no source documents: the twin answers them with a temporary
# error and value 0 (the spec's realtime_start edge case below).
NO_LIVE_VALUE = frozenset({"blood_pressure", "blood_sugar", "ecg", "fatigue", "health_check"})
_BEYOND_THREE = "data_types_beyond_heart_rate_spo2_and_hrv"

HandlerResult = None | dict[str, Any] | list[tuple[str, dict[str, Any]]]
HANDLERS: dict[str, Callable[[Twin, dict[str, Any]], HandlerResult]] = {}
READERS: dict[str, Callable[[DeviceState], bytes]] = {}


def handler(name: str):
    """Register a command handler by spec command name."""

    def deco(fn):
        HANDLERS[name] = fn
        return fn

    return deco


def reader(char_name: str):
    """Register a GATT read handler by characteristic name."""

    def deco(fn):
        READERS[char_name] = fn
        return fn

    return deco


class Reject(Exception):
    """Raised by a handler: ignore this packet and log the reason."""


@dataclass
class Outgoing:
    char_uuid: str
    data: bytes


@dataclass
class Event:
    """Something that happened on the device that has no packet (blink, link drop)."""

    kind: str
    detail: dict[str, Any] = field(default_factory=dict)


class Twin:
    """A simulated device speaking the protocol described by one spec."""

    stream_interval = 1.0  # seconds between live-measurement answers
    live_activity_interval = 2.0  # seconds between live_activity reports while totals change

    def __init__(
        self,
        spec: dict[str, Any],
        state: DeviceState | None = None,
        clock=None,
        monotonic: Callable[[], float] | None = None,
    ):
        self.spec = spec
        self.codec = Codec(spec)
        # Other action bytes that also start a live measurement, from the spec's realtime_start
        # edge cases "action byte is <n>" that carry a `value` (e.g. 0 and 0x25 in the vendor
        # app): value -> (edge-case key for the packet log, confidence).
        self.start_action_aliases: dict[int, tuple[str, str]] = self.codec.edge_case_values(
            "realtime_start", "action byte is "
        )
        self.state = state if state is not None else DeviceState.seeded()
        if clock is not None:
            self.state.clock = clock
        self.state.apply_profile(spec.get("id", ""))  # no-op for the band
        self.log = PacketLog()
        self.events: list[Event] = []
        self.link_up = True
        self.on_event: Callable[[Event], None] | None = None
        self._monotonic = monotonic or time.monotonic
        self._current: PacketRecord | None = None
        self._rx: dict[str, Any] = {}  # per-framing reassembly of incoming writes
        self._reported_battery = (self.state.battery, self.state.charging)
        self._reported_live = self._live_totals()
        self._live_last: float | None = None
        # button reports waiting for their time (see press): (due on the monotonic clock, event)
        self._pending_presses: list[tuple[float, str]] = []

    @classmethod
    def from_spec(cls, spec: dict[str, Any], **kwargs) -> Twin:
        return cls(spec, **kwargs)

    # --- events and link

    def emit_event(self, kind: str, **detail: Any) -> None:
        ev = Event(kind, detail)
        self.events.append(ev)
        if self.on_event:
            self.on_event(ev)

    def drop_link(self, reason: str = "") -> None:
        self.link_up = False
        self._rx.clear()
        self._pending_presses = []
        self.state.live.clear()
        self.emit_event("link_dropped", reason=reason)

    def reconnect(self) -> None:
        self.link_up = True
        self._rx.clear()
        self.emit_event("link_up")

    # --- simulated touches (a twin control, not a protocol fact: see press)

    def can_press(self) -> bool:
        """Whether this spec has a device_report kind the twin can send for a press."""
        return "button_event" in self._report_kinds()

    def press(self, event: str, at: float | None = None) -> bool:
        """Simulate a press: a ``device_report`` of kind ``button_event`` with ``event`` (a value of
        that field's enum, e.g. "single" or "long_press") goes out on the next tick at or after
        ``at`` (monotonic seconds; default now). Nothing is queued while the link is down. The
        report is vendor-doc in the spec and not checked on a real device."""
        if not self.link_up or not self.can_press():
            return False
        self._pending_presses.append((self._monotonic() if at is None else at, event))
        return True

    def rely_on_unknown(self, name: str) -> None:
        """Handlers call this when they use a spec edge case marked ``confidence: unknown``."""
        if self._current is not None:
            self._current.add_unknown(name)

    # --- logging

    def _record(self, direction: str, char_uuid: str, data: bytes) -> PacketRecord:
        rec = PacketRecord(
            ts=self.state.clock.now().isoformat(timespec="milliseconds"),
            direction=direction,
            char_uuid=char_uuid,
            hex=data.hex(" ").upper(),
        )
        return self.log.add(rec)

    def _ignore(self, rec: PacketRecord, why: str) -> list[Outgoing]:
        rec.note = f"ignored: {why}"
        log.warning("ignored packet %s: %s", rec.hex, why)
        return []

    # --- writes

    def handle_write(self, char_uuid: str, data: bytes) -> list[Outgoing]:
        data = bytes(data)
        rec = self._record("in", char_uuid, data)
        if not self.link_up:
            return self._ignore(rec, "link is down")
        framing = self.codec.framing_for_write(char_uuid)
        if framing is None:
            return self._ignore(rec, "not a write characteristic of this spec")
        if isinstance(framing, LengthPrefixedFraming):
            asm = self._rx.setdefault(framing.name, framing.reassembler())
            messages = asm.feed(data)
            if not messages:
                if not asm.pending:
                    return self._ignore(rec, "no magic byte in this chunk")
                rec.note = f"buffered: {asm.pending} byte(s) of a longer message"
                return []
            out: list[Outgoing] = []
            for i, msg in enumerate(messages):
                r = rec if i == 0 else self._record("in", char_uuid, msg)
                if i == 0 and msg != data:
                    r.note = f"message of {len(msg)} bytes completed"
                out += self._dispatch(r, framing, msg)
            return out
        return self._dispatch(rec, framing, data)

    def _dispatch(self, rec: PacketRecord, framing: Framing, data: bytes) -> list[Outgoing]:
        try:
            decoded = self.codec.decode(data, "request", framing=framing.name)
        except FramingError as e:
            return self._ignore(rec, str(e))
        except UnknownCommand as e:
            return self._ignore(rec, str(e))
        except CodecError as e:
            return self._ignore(rec, f"cannot decode: {e}")
        rec.command, rec.kind, rec.summary = decoded.command, decoded.kind, decoded.summary()
        for u in decoded.unknown_fields:
            rec.add_unknown(u)
        if (self.codec.command(decoded.command).get("response") or {}).get("none"):
            for u in self.codec.unknown_fields(
                self.codec.command(decoded.command), "response", None
            ):
                rec.add_unknown(u)  # relying on "no answer" when that is itself unknown
        if decoded.warnings:
            rec.note = "; ".join(decoded.warnings)
            for w in decoded.warnings:  # a const mismatch is a spec edge case (e.g. keepalive 0x33)
                rec.add_unknown(f"{decoded.command}.edge_case.{w.split('=')[0]}_differs_from_const")
        fn = HANDLERS.get(decoded.command)
        if fn is None:
            return self._ignore(rec, f"no handler for {decoded.command}")
        self._current = rec
        try:
            result = fn(self, decoded.values)
        except Reject as e:
            return self._ignore(rec, str(e))
        except Exception as e:  # a handler bug must never escape into a transport
            log.exception("handler for %s failed", decoded.command)
            rec.note = f"internal error: handler failed: {type(e).__name__}: {e}"
            return []
        finally:
            self._current = None
        try:
            return self._answers(decoded.command, result)
        except CodecError as e:
            log.error("cannot encode answer to %s: %s", decoded.command, e)
            rec.note = f"internal error: cannot encode answer: {e}"
            return []

    def _answers(self, command: str, result: HandlerResult) -> list[Outgoing]:
        if result is None:
            return []
        cmd = self.codec.command(command)
        resp = cmd.get("response") or {}
        if resp.get("none"):
            raise CodecError(f"{command} has no answer but its handler returned one")
        pairs = result if isinstance(result, list) else [(None, result)]
        out = []
        for kind, values in pairs:
            if bool(resp.get("packets")) != (kind is not None):
                raise CodecError(f"{command}: handler result does not match the response shape")
            out.append(self._send(command, values, kind))
        return out

    def _send(self, command: str, values: dict[str, Any], kind: str | None = None) -> Outgoing:
        data = self.codec.encode_response(command, values, kind)
        framing = self.codec.framing_of(command)
        char = self.codec.notify_uuid(framing)
        decoded = self.codec.decode(data, "response", framing=framing.name)
        rec = self._record("out", char, data)
        rec.command, rec.kind, rec.summary = command, decoded.kind, decoded.summary()
        rec.unknown_fields = list(decoded.unknown_fields)
        if command == "device_report" and kind == "battery":  # keeps tick() from repeating it
            self._reported_battery = (self.state.battery, self.state.charging)
        return Outgoing(char, data)

    # --- streams

    def tick(self, now: float | None = None) -> list[Outgoing]:
        """Advance streams: one answer per running live measurement per ``stream_interval``."""
        if not self.link_up:
            return []
        now = self._monotonic() if now is None else now
        out = []
        for m in list(self.state.live.values()):
            if m.paused:
                continue
            if m.last_emit is None or now - m.last_emit >= self.stream_interval - 1e-9:
                m.last_emit = now
                out.append(self._send("realtime_start", self.live_answer(m.kind)))
        out += self._device_reports(now)
        return out

    # --- device reports (notifications the device sends on its own)

    def _report_kinds(self) -> set[str]:
        notif = self.codec.notifications.get("device_report")
        if notif is None:
            return set()
        return {p["kind"] for p in (notif.get("response") or {}).get("packets", [])}

    def _live_totals(self) -> tuple[int, int, int]:
        s = self.state
        return (s.steps, s.calories, s.distance)

    def _device_reports(self, now: float) -> list[Outgoing]:
        kinds = self._report_kinds()
        out: list[Outgoing] = []
        battery = (self.state.battery, self.state.charging)
        if battery != self._reported_battery:
            self._reported_battery = battery
            if "battery" in kinds:
                out.append(
                    self._send(
                        "device_report", {"level": battery[0], "charging": battery[1]}, "battery"
                    )
                )
        if self._pending_presses:
            ready = [e for at, e in self._pending_presses if at <= now + 1e-9]
            self._pending_presses = [p for p in self._pending_presses if p[0] > now + 1e-9]
            for event in ready:
                out.append(self._send("device_report", {"event": event}, "button_event"))
        totals = self._live_totals()
        due = self._live_last is None or now - self._live_last >= self.live_activity_interval
        if totals != self._reported_live and due:
            self._reported_live = totals
            self._live_last = now
            if "live_activity" in kinds:
                steps, calories, distance = totals
                out.append(
                    self._send(
                        "device_report",
                        {"steps": steps, "calories": calories, "distance": distance},
                        "live_activity",
                    )
                )
        return out

    def live_answer(self, kind: str) -> dict[str, Any]:
        """The realtime_start answer values for the current state (not worn: error, value 0)."""
        if not self.state.worn:
            return {"data_type": kind, "error_code": "not_worn", "value": 0}
        if kind in NO_LIVE_VALUE:  # the value layout is not documented: a temporary error
            self.rely_on_unknown(f"realtime_start.edge_case.{_BEYOND_THREE}")
            return {"data_type": kind, "error_code": "temporary_error", "value": 0}
        value = {
            "heart_rate": self.state.heart_rate,
            "spo2": self.state.spo2,
            "hrv": self.state.hrv,
            "stress": self.state.stress,  # 0 to 100, illustrative (spec edge case)
            "skin_temperature": self.state.skin_temp_raw,  # scale unknown in the spec
        }
        if kind == "skin_temperature":
            self.rely_on_unknown("realtime_start.edge_case.skin_temperature_scale")
        if kind == "stress":
            self.rely_on_unknown(f"realtime_start.edge_case.{_BEYOND_THREE}")
        return {"data_type": kind, "error_code": "ok", "value": value[kind]}

    # --- GATT reads

    def read(self, char_uuid: str) -> bytes:
        ch = self.codec.char_by_uuid(char_uuid)
        if ch is None or ch.role != "read":
            raise KeyError(f"{char_uuid} is not a read characteristic of this spec")
        fn = READERS.get(ch.name)
        if fn is None:
            raise KeyError(f"no read handler for characteristic {ch.name!r}")
        data = fn(self.state)
        rec = self._record("read", ch.uuid, data)
        rec.command, rec.summary = ch.ref, f"{ch.ref} = {data.decode('utf-8', 'replace')!r}"
        return data


# ----------------------------------------------------------------------------- readers


@reader("firmware_revision")
def _read_firmware(state: DeviceState) -> bytes:
    return state.firmware.encode("utf-8")


@reader("hardware_revision")
def _read_hardware(state: DeviceState) -> bytes:
    return state.hardware.encode("utf-8")


# ----------------------------------------------------------------------------- handlers


def _date_problem(
    year: int, month: int, day: int, hour: int, minute: int, second: int
) -> str | None:
    """What is wrong with a date and time, in the twin's own words (CPython words its ValueError
    differently from version to version, and the packet log must not depend on that)."""
    if not 1 <= month <= 12:
        return f"month {month} is not 1 to 12"
    if not 1 <= day <= calendar.monthrange(year, month)[1]:
        return f"day {day} is not in month {month} of {year}"
    for name, value, top in (("hour", hour, 23), ("minute", minute, 59), ("second", second, 59)):
        if not 0 <= value <= top:
            return f"{name} {value} is not 0 to {top}"
    return None


@handler("set_time")
def _set_time(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    problem = _date_problem(
        2000 + req["year"], req["month"], req["day"], req["hour"], req["minute"], req["second"]
    )
    if problem:
        raise Reject(f"invalid date or time: {problem}")
    when = datetime(
        2000 + req["year"], req["month"], req["day"], req["hour"], req["minute"], req["second"]
    )
    twin.rely_on_unknown("set_time.edge_case.time_zone")
    twin.state.clock.set(when)  # stored as received; the time zone is an open question in the spec
    resp_fields = twin.codec.command("set_time")["response"]["fields"]
    values: dict[str, Any] = {}
    for f in resp_fields:
        if f["type"] == "bool":
            values[f["name"]] = twin.state.features.get(f["name"], False)
        elif f["type"] == "flags":
            names = f["bits"].values()
            values[f["name"]] = {n for n in names if twin.state.features.get(n, False)}
    return values


@handler("battery")
def _battery(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    return {"level": twin.state.battery, "charging": twin.state.charging}


@handler("blink")
def _blink(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    twin.emit_event("blink")
    return None


@handler("reboot")
def _reboot(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    twin.drop_link("reboot")
    return None


@handler("factory_reset")
def _factory_reset(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    twin.state.factory_reset()
    twin.state.apply_profile(twin.spec.get("id", ""))  # the ring's own defaults come back
    twin._reported_live = twin._live_totals()
    twin.drop_link("factory_reset")
    return None


@handler("realtime_start")
def _realtime_start(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    kind, action = req["data_type"], req["action"]
    if not isinstance(kind, str):
        raise Reject(f"unsupported data_type {kind!r}")
    live = twin.state.live
    alias = twin.start_action_aliases.get(action) if isinstance(action, int) else None
    if action == "start" or alias is not None:
        if alias is not None and alias[1] == "unknown":
            twin.rely_on_unknown(f"realtime_start.edge_case.{alias[0]}")
        live[kind] = LiveMeasurement(kind, last_emit=twin._monotonic())
        return twin.live_answer(kind)
    if action == "pause" and kind in live:
        live[kind].paused = True
    elif action == "continue" and kind in live:
        live[kind].paused = False
    elif action == "stop":
        live.pop(kind, None)
    elif not isinstance(action, str):
        raise Reject(f"unsupported action {action!r}")
    return None


@handler("realtime_stop")
def _realtime_stop(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    if isinstance(req["data_type"], str):
        twin.state.live.pop(req["data_type"], None)
    return None


@handler("realtime_keepalive")
def _realtime_keepalive(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    # The spec documents no timeout and no answer; accepted (any mode byte) and ignored.
    return None


@handler("heart_rate_settings")
def _hr_settings(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    auto = twin.state.hr_auto
    action = req["action"]
    if action not in ("read", "write"):
        raise Reject(f"unsupported action {action!r}")
    if action == "write":
        if req["enabled"] not in ("on", "off"):
            raise Reject(f"unsupported enabled value {req['enabled']!r}")
        auto.enabled = req["enabled"] == "on"
        auto.interval = req["interval"]
    code = twin.codec.enum_code("heart_rate_settings", "request", "action", action)
    return {"action": code, "enabled": "on" if auto.enabled else "off", "interval": auto.interval}


def _auto_switch(command: str, attr: str) -> None:
    """Register the handler of an on/off settings command (spo2, stress, hrv): the switch lives
    in ``DeviceState.<attr>``. Any enabled value other than 1 counts as off (spec edge case)."""

    @handler(command)
    def _handle(twin: Twin, req: dict[str, Any]) -> HandlerResult:
        action = req["action"]
        if action not in ("read", "write"):
            raise Reject(f"unsupported action {action!r}")
        if action == "write":
            enabled = req["enabled"]
            if enabled != "off" and enabled != "on":
                twin.rely_on_unknown(f"{command}.edge_case.off_written_as_2")
            setattr(twin.state, attr, enabled == "on")
        code = twin.codec.enum_code(command, "request", "action", action)
        return {"action": code, "enabled": "on" if getattr(twin.state, attr) else "off"}

    _handle.__name__ = f"_{command}"


_auto_switch("spo2_settings", "spo2_auto")
_auto_switch("stress_settings", "stress_auto")
_auto_switch("hrv_settings", "hrv_auto")


def _action(twin: Twin, command: str, req: dict[str, Any]) -> tuple[str, int]:
    action = req["action"]
    if action not in ("read", "write"):
        raise Reject(f"unsupported action {action!r}")
    return action, twin.codec.enum_code(command, "request", "action", action)


@handler("goals")
def _goals(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    action, code = _action(twin, "goals", req)
    goals = twin.state.goals
    names = ("steps", "calories", "distance", "exercise_minutes", "sleep_minutes")
    if action == "write":
        for name in names:
            setattr(goals, name, req[name])
    twin.rely_on_unknown("goals.edge_case.byte_order_of_the_goals")
    return {"action": code, **{name: getattr(goals, name) for name in names}}


@handler("user_profile")
def _user_profile(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    action, code = _action(twin, "user_profile", req)
    profile = twin.state.profile
    if action == "write":
        for name in ("time_format", "units", "sex"):
            if not isinstance(req[name], str):
                raise Reject(f"unsupported {name} value {req[name]!r}")
        for name in vars(profile):
            setattr(profile, name, req[name])
    twin.rely_on_unknown("user_profile.edge_case.answer_layout")
    return {"action": code, **vars(profile)}


@handler("today_summary")
def _today_summary(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    s = twin.state
    twin.rely_on_unknown("today_summary.edge_case.request_form")
    active_seconds = len([x for x in s._today_slots() if x.active()]) * 15 * 60
    return {
        "total_steps": s.steps,
        "running_steps": 0,  # the twin does not model running
        "calories": s.calories,
        "distance": s.distance,
        "activity_seconds": min(active_seconds, 65535),  # 15 minutes per active slot
    }


@handler("menstruation_settings")
def _menstruation(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    action, code = _action(twin, "menstruation_settings", req)
    data = twin.state.menstruation
    if action == "write":
        for name in vars(data):
            setattr(data, name, req[name])
    return {"action": code, **vars(data)}


_TYPE_MAX = {"u8": 255, "u16": 65535, "u24": 2**24 - 1, "u32": 2**32 - 1}


def _field_max(f: dict[str, Any]) -> int:
    """Largest value a field can carry: its spec range if present, else the type's maximum."""
    if "range" in f:
        return int(f["range"][1])
    return _TYPE_MAX.get(f["type"], 255)


def _days_back(today: date, n: int) -> date | None:
    """``today - n days``, or None when that is not a representable date."""
    try:
        return today - timedelta(days=n)
    except (OverflowError, ValueError):
        return None


def _days_ago_limit(twin: Twin, command: str, group: str) -> int:
    """The most days ago a record's ``days_ago`` field can report (from the spec)."""
    group_field = twin.codec.field_spec(command, "response", group)
    sub = next(f for f in group_field["fields"] if f["name"] == "days_ago")
    return _field_max(sub)


def _reportable(today: date, day: date, limit: int) -> int | None:
    """days_ago for ``day`` when it lies within 0..limit days before ``today``, else None."""
    ago = (today - day).days
    return ago if 0 <= ago <= limit else None


def _day_from_start(day_start: int) -> date:
    # The vendor app sends the current local-shifted time (now plus the UTC offset), not
    # midnight; other clients send midnight. Floor division gives the same calendar day for
    # both.
    return _EPOCH + timedelta(days=day_start // 86400)


@handler("steps_history")
def _steps_history(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    day = _days_back(twin.state.today(), req["day_offset"])
    if day is None or not 2000 <= day.year <= 2099:  # the answer carries a two-digit BCD year
        return [("no_data", {})]
    active = twin.state.active_slots(day)
    if not active:
        return [("no_data", {})]
    n = len(active)
    out: list[tuple[str, dict[str, Any]]] = [
        ("header", {"packet_count": n, "calorie_scale_flag": twin.state.calorie_scale_flag})
    ]
    for idx, (slot_no, s) in enumerate(active):
        out.append(
            (
                "slot",
                {
                    "year": day.year - 2000,
                    "month": day.month,
                    "day": day.day,
                    "slot": slot_no,
                    "packet_index": idx,
                    "packet_count": n,
                    "calories": s.calories,
                    "steps": s.steps,
                    "distance": s.distance,
                },
            )
        )
    return out


@handler("heart_rate_history")
def _hr_history(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    day = _day_from_start(req["day_start"])
    if not twin.state.has_hr(day):
        return [("no_data", {})]
    values = twin.state.day_hr(day)
    first_n = twin.codec.array_count("heart_rate_history", "first_values", "values")
    next_n = twin.codec.array_count("heart_rate_history", "values", "values")
    chunks = [values[:first_n]]
    rest = values[first_n:]
    chunks += [rest[i : i + next_n] for i in range(0, len(rest), next_n)]
    total = 1 + len(chunks)  # header counts itself
    out: list[tuple[str, dict[str, Any]]] = [
        ("header", {"packet_count": total, "interval": HR_SLOT_MINUTES})
    ]
    ts = (day - _EPOCH).days * 86400
    for i, chunk in enumerate(chunks):
        padded = chunk + [0] * ((first_n if i == 0 else next_n) - len(chunk))
        if i == 0:
            out.append(("first_values", {"packet_index": 1, "timestamp": ts, "values": padded}))
        else:
            out.append(("values", {"packet_index": i + 1, "values": padded}))
    return out


@handler("find_device")
def _find_device(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    twin.emit_event("find_device")
    return None


@handler("hrv_history")
def _hrv_history(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    day = _days_back(twin.state.today(), req["day_offset"])
    if day is None or not twin.state.has_hrv(day):
        return [("no_data", {})]
    values = twin.state.day_hrv(day)
    first_n = twin.codec.array_count("hrv_history", "first_values", "values")
    next_n = twin.codec.array_count("hrv_history", "values", "values")
    chunks = [values[:first_n]]
    rest = values[first_n:]
    chunks += [rest[i : i + next_n] for i in range(0, len(rest), next_n)]
    # total_size: packets including the header (the spec does not define it further).
    out: list[tuple[str, dict[str, Any]]] = [
        ("header", {"total_size": 1 + len(chunks), "interval": HRV_SLOT_MINUTES})
    ]
    for i, chunk in enumerate(chunks):
        width = first_n if i == 0 else next_n
        padded = chunk + [0] * (width - len(chunk))
        if i == 0:
            # days_ago echoes the requested day offset (today = 0).
            first = {"packet_index": 1, "days_ago": req["day_offset"], "values": padded}
            out.append(("first_values", first))
        else:
            out.append(("values", {"packet_index": i + 1, "values": padded}))
    return out


@handler("stress_history")
def _stress_history(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    """Today's 48 half-hour values, laid out like hrv_history (the request has no day field)."""
    day = twin.state.today()
    if not twin.state.has_stress(day):
        return [("no_data", {})]
    values = twin.state.day_stress(day)
    first_n = twin.codec.array_count("stress_history", "first_values", "values")
    next_n = twin.codec.array_count("stress_history", "values", "values")
    chunks = [values[:first_n]]
    rest = values[first_n:]
    chunks += [rest[i : i + next_n] for i in range(0, len(rest), next_n)]
    out: list[tuple[str, dict[str, Any]]] = [
        ("header", {"total_size": 1 + len(chunks), "interval": STRESS_SLOT_MINUTES})
    ]
    for i, chunk in enumerate(chunks):
        width = first_n if i == 0 else next_n
        padded = chunk + [0] * (width - len(chunk))
        if i == 0:
            out.append(("first_values", {"packet_index": 1, "start_offset": 0, "values": padded}))
        else:
            out.append(("values", {"packet_index": i + 1, "values": padded}))
    return out


@handler("touch_control")
def _touch_control(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    mode, action = req["mode"], req["action"]
    if mode not in ("touch", "gesture") or action not in ("read", "write"):
        raise Reject(f"unsupported action {action!r} or mode {mode!r}")
    if action == "write":
        app, strength = req["app_type"], req["strength"]
        if not isinstance(app, str):
            raise Reject(f"unsupported app_type {app!r}")
        if mode == "gesture" and not 1 <= strength <= 10:  # the vendor guide: 1 to 10
            raise Reject(f"gesture strength {strength} is outside 1 to 10")
        twin.state.touch[mode] = (app, strength if mode == "gesture" else 0)
        twin.rely_on_unknown("touch_control.edge_case.answer_to_a_write")
    app, strength = twin.state.touch[mode]
    return {"reserved_1": 0, "reserved_2": 0, "app_type": app, "strength": strength}


@handler("device_support")
def _device_support(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    fields = twin.codec.command("device_support")["response"]["fields"]
    return {f["name"]: {n for n in f["bits"].values() if n in twin.state.support} for f in fields}


def _temperature_samples(slots: list[float | None]) -> bytes:
    """Raw bytes of a day's slots: one byte per reading, empty slots run-length coded (the
    spec's rule: raw 129 to 255 means raw - 128 empty slots)."""
    out, gap = bytearray(), 0
    for t in slots:
        if t is None:
            gap += 1
            if gap == 127:
                out.append(128 + gap)
                gap = 0
            continue
        if gap:
            out.append(128 + gap)
            gap = 0
        out.append(temp_to_raw(t))
    if gap:
        out.append(128 + gap)
    return bytes(out)


@handler("temperature_history")
def _temperature_history(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    day = _days_back(twin.state.today(), req["day_offset"])
    slots = twin.state.temp_days.get(day, []) if day else []
    return {
        "day_index": req["day_offset"],
        "interval": TEMP_SLOT_MINUTES,
        "samples": _temperature_samples(slots),
    }


def _sleep_day_bytes(twin: Twin, n_stages: int) -> int:
    """Bytes left in a night record after the length byte, from the spec's stages field:
    the stage list takes ``record_size`` per entry and ``length_adjust`` is minus the fixed part."""
    days = twin.codec.field_spec("sleep_history", "response", "days")
    stages = next(f for f in days["fields"] if f["name"] == "stages")
    return n_stages * int(stages["record_size"]) - int(stages.get("length_adjust", 0))


@handler("sleep_history")
def _sleep_history(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    today = twin.state.today()
    limit = _days_ago_limit(twin, "sleep_history", "days")
    max_nights = _field_max(twin.codec.field_spec("sleep_history", "response", "day_count"))
    days = []
    for night in twin.state.sleep_log:
        ago = _reportable(today, night.day, limit)  # nights outside the window are skipped
        if ago is None or len(days) >= max_nights:
            continue
        stages = [{"stage": name, "minutes": mins} for name, mins in night.stages]
        days.append(
            {
                "days_ago": ago,
                "day_bytes": _sleep_day_bytes(twin, len(stages)),
                "sleep_start": night.start,
                "sleep_end": night.end,
                "stages": stages,
            }
        )
    return {"day_count": len(days), "days": days}


@handler("spo2_history")
def _spo2_history(twin: Twin, req: dict[str, Any]) -> HandlerResult:
    today = twin.state.today()
    limit = _days_ago_limit(twin, "spo2_history", "blocks")
    blocks = []
    for day in sorted(twin.state.spo2_days, reverse=True):
        hours = twin.state.spo2_days[day]
        ago = _reportable(today, day, limit)  # days outside the window are skipped
        if ago is None or not any(lo or hi for lo, hi in hours):
            continue
        blocks.append({"days_ago": ago, "hours": [{"min": lo, "max": hi} for lo, hi in hours]})
    return {"blocks": blocks}


__all__ = ["Event", "Outgoing", "Reject", "Twin", "handler", "reader"]
