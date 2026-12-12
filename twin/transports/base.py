"""Transport interface and the host that owns the twin.

``TwinHost`` runs the Twin, the FaultyLink and an optional RecordingPlayer on a real-time tick
loop (asyncio), fans packets out to connected clients, and publishes events (state snapshot,
packet-log record, fault, link up/down) to subscribers. A ``Transport`` only talks to a host.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import math
import time
from abc import ABC, abstractmethod
from collections.abc import Callable
from pathlib import Path
from typing import Any

from moq1.core import FaultConfig, FaultyLink, RecordingPlayer, Twin, load_recording
from moq1.core.engine import Event, Outgoing
from moq1.core.state import DeviceState, Slot
from moq1.spec import find_root

log = logging.getLogger("moq1.host")

SETTABLE = (
    "heart_rate",
    "hrv",
    "spo2",
    "battery",
    "steps",
    "calories",
    "distance",
    "charging",
    "worn",
)
ATT_OVERHEAD = 3
MAX_MTU = 517
FAULTS = ("latency", "mtu", "packet_loss", "disconnect", "low_battery", "not_worn", "charging")
# Simulated touches (a twin control, unverified). "double" is two single presses DOUBLE_GAP_S
# apart: the spec's button_event has no double value.
TOUCHES = ("single", "double", "long_press")
DOUBLE_GAP_S = 0.25


class HostError(ValueError):
    """A control request is invalid (unknown field, fault or recording; bad value)."""


class Transport(ABC):
    """A way for an app to reach the twin. Implementations only move bytes.

    Contract: the host owns the tick loop (``async with host.running():`` in the runner). A
    transport's ``start(host)`` only attaches (listeners, servers) and ``stop()`` only detaches
    and releases its own resources; neither starts or stops the loop. Send host output with
    ``host.add_notify_listener``, feed input with ``host.write`` / ``host.read``, and watch
    ``host.add_link_listener`` to drop your connection when the link drops.
    """

    name: str = "transport"

    @abstractmethod
    async def start(self, host: TwinHost) -> None:
        """Begin serving the given host."""

    @abstractmethod
    async def stop(self) -> None:
        """Stop serving and release resources."""


class TwinHost:
    def __init__(
        self,
        twin: Twin,
        seed: int = 0,
        tick_interval: float = 0.05,
        recordings_dir: Path | None = None,
        monotonic: Callable[[], float] | None = None,
    ):
        self.twin = twin
        self.link = FaultyLink(twin, FaultConfig(), seed=seed)
        self.player: RecordingPlayer | None = None
        self.recording_name: str | None = None
        self.tick_interval = tick_interval
        self.recordings_dir = recordings_dir or self._find_recordings()
        self.active_faults: dict[str, dict[str, Any]] = {}
        self._clock = monotonic or time.monotonic
        self._t0 = self._clock()
        self._notify_listeners: list[Callable[[Outgoing], None]] = []
        self._link_listeners: list[Callable[[bool, str], None]] = []
        self._subscribers: list[Callable[[dict[str, Any]], None]] = []
        self._log_seen = twin.log.total
        self._last_state: dict[str, Any] | None = None
        self._task: asyncio.Task | None = None
        twin.on_event = self._on_twin_event
        twin._monotonic = self.now  # live-measurement timing follows the host clock

    # --- spec helpers

    @property
    def device_id(self) -> str:
        return self.twin.spec.get("id", "unknown")

    def uart_write_uuid(self) -> str:
        codec = self.twin.codec
        ref = codec.framings[codec.default_framing].write_ref
        return codec.char_uuid(ref)  # type: ignore[arg-type]

    def _find_recordings(self) -> Path | None:
        try:
            root = find_root()
        except Exception:  # pragma: no cover - no repo around
            return None
        matches = list(root.glob(f"devices/*/{self.device_id}/recordings"))
        return matches[0] if matches else None

    def recordings(self) -> list[str]:
        if not self.recordings_dir or not self.recordings_dir.is_dir():
            return []
        return sorted(p.stem for p in self.recordings_dir.glob("*.jsonl"))

    def recording_notes(self) -> dict[str, str]:
        """The optional header ``note`` of each recording that has one. Free text from the file:
        reported as is, never acted on (output layers mark it untrusted). Not part of the
        snapshot (the TS twin's snapshot is checked against vectors); the /control channel
        sends it once as ``{"type": "recording_notes", "notes": {...}}``."""
        notes: dict[str, str] = {}
        for name in self.recordings():
            assert self.recordings_dir is not None
            try:
                with open(self.recordings_dir / f"{name}.jsonl", encoding="utf-8") as fh:
                    header = json.loads(fh.readline())
            except (OSError, ValueError):
                continue
            note = header.get("note") if isinstance(header, dict) else None
            if isinstance(note, str):
                notes[name] = note
        return notes

    # --- time

    def now(self) -> float:
        return self._clock() - self._t0

    # --- subscriptions

    def add_notify_listener(self, fn: Callable[[Outgoing], None]) -> None:
        self._notify_listeners.append(fn)

    def remove_notify_listener(self, fn: Callable[[Outgoing], None]) -> None:
        if fn in self._notify_listeners:
            self._notify_listeners.remove(fn)

    def add_link_listener(self, fn: Callable[[bool, str], None]) -> None:
        self._link_listeners.append(fn)

    def remove_link_listener(self, fn: Callable[[bool, str], None]) -> None:
        if fn in self._link_listeners:
            self._link_listeners.remove(fn)

    def subscribe(self, fn: Callable[[dict[str, Any]], None]) -> None:
        """Receive every published event (dicts with a ``type`` key)."""
        self._subscribers.append(fn)

    def unsubscribe(self, fn: Callable[[dict[str, Any]], None]) -> None:
        if fn in self._subscribers:
            self._subscribers.remove(fn)

    def publish(self, event: dict[str, Any]) -> None:
        for fn in list(self._subscribers):
            try:
                fn(event)
            except Exception:  # a broken subscriber must not stop the twin
                log.exception("subscriber failed")

    def _on_twin_event(self, ev: Event) -> None:
        self.publish({"type": "event", "kind": ev.kind, "detail": ev.detail})
        if ev.kind in ("link_dropped", "link_up"):
            up = ev.kind == "link_up"
            reason = str(ev.detail.get("reason", ""))
            for fn in list(self._link_listeners):
                fn(up, reason)

    # --- snapshots

    def snapshot(self) -> dict[str, Any]:
        s = self.twin.state
        rec = None
        if self.player is not None:
            rec = {
                "name": self.recording_name,
                "finished": self.player.finished,
                "position_s": round(self._position(), 1),
                "duration_s": self.player.recording.duration,
            }
        return {
            "type": "state",
            "device": self.device_id,
            "simulated": True,
            "link_up": self.twin.link_up,
            "heart_rate": s.heart_rate,
            "hrv": s.hrv,
            "spo2": s.spo2,
            "steps": s.steps,
            "calories": s.calories,
            "distance": s.distance,
            "battery": s.battery,
            "charging": s.charging,
            "worn": s.worn,
            "sleep_stage": s.sleep_stage,
            "live": sorted(s.live),
            "faults": sorted(self.active_faults),
            "locked": sorted(s.locked),
            "recording": rec,
            "recordings": self.recordings(),
            "firmware": s.firmware,
            "hardware": s.hardware,
        }

    def _position(self) -> float:
        p = self.player
        if p is None or p.started_at is None:
            return 0.0
        return min(p.recording.duration, (self.now() - p.started_at) * p.speed)

    # --- the pump

    def pump(self) -> list[Outgoing]:
        """One step: advance the recording, the link and the engine; fan out and publish."""
        now = self.now()
        if self.player is not None:
            self.player.update(now)  # a finished player is kept so the panel can show it
        outs = self.link.poll(now)
        for out in outs:
            for fn in list(self._notify_listeners):
                fn(out)
        for rec in self.twin.log.since(self._log_seen):
            self.publish({"type": "log", "record": rec.to_dict()})
        self._log_seen = self.twin.log.total
        snap = self.snapshot()
        snap_cmp = {k: v for k, v in snap.items() if k != "recording"}
        rec_pos = snap["recording"]
        if snap_cmp != self._last_state or (rec_pos and not rec_pos["finished"]):
            self._last_state = snap_cmp
            self.publish(snap)
        return outs

    async def run(self) -> None:
        while True:
            try:
                self.pump()
            except Exception as e:  # keep the loop alive; leave a trace in the packet log
                log.exception("pump failed")
                rec = self.twin._record("fault", "", b"")
                rec.command = "host_error"
                rec.summary = f"host error {type(e).__name__}: {e}"
                rec.note = "the host loop caught an exception and carries on"
            await asyncio.sleep(self.tick_interval)

    def start_loop(self) -> None:
        if self._task is None:
            self._task = asyncio.get_running_loop().create_task(self.run())

    @contextlib.asynccontextmanager
    async def running(self):
        """Own the tick loop for the duration of the block. Transports never start it."""
        self.start_loop()
        try:
            yield self
        finally:
            await self.stop_loop()

    async def stop_loop(self) -> None:
        if self._task is not None:
            self._task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self._task
            self._task = None

    # --- GATT-like operations (used by transports)

    def write(self, char_uuid: str, data: bytes) -> None:
        self.link.send(char_uuid, data, self.now())
        self.pump()

    def read(self, char_uuid: str) -> bytes:
        if not self.twin.link_up:
            raise HostError("link is down")
        return self.twin.read(char_uuid)

    # --- control operations (panel, MCP)

    def set_field(self, name: str, value: Any) -> None:
        s = self.twin.state
        if name not in SETTABLE:
            raise HostError(f"cannot set {name!r}; settable: {', '.join(SETTABLE)}")
        if name in s.locked:
            raise HostError(f"{name} is held by an active fault; clear the fault first")
        if name in ("charging", "worn"):
            setattr(s, name, bool(value))
        elif name in ("steps", "calories", "distance"):
            self._set_total(name, _int(name, value, 0, 10_000_000))
        else:
            hi = 255 if name != "battery" else 100
            if name == "spo2":
                hi = 100
            setattr(s, name, _int(name, value, 0, hi))
        self.pump()

    def _set_total(self, attr: str, total: int) -> None:
        """Make today's total ``total`` by adjusting the step slots (current slot first)."""
        s = self.twin.state
        now = s.clock.now()
        slots = s.day_slots(now.date())
        diff = total - getattr(s, attr)
        order = list(range((now.hour * 60 + now.minute) // 15, -1, -1)) + list(
            range(95, (now.hour * 60 + now.minute) // 15, -1)
        )
        for i in order:
            if diff == 0:
                break
            slot: Slot = slots[i]
            cur = getattr(slot, attr)
            new = max(0, min(65535, cur + diff))
            setattr(slot, attr, new)
            diff -= new - cur

    def _min_mtu(self) -> int:
        """Smallest MTU that still carries one fixed packet: packet length + 3 (ATT overhead)."""
        codec = self.twin.codec
        fr = codec.framings.get(codec.default_framing)
        return int(getattr(fr, "length", 16)) + ATT_OVERHEAD

    def _clean_fault_params(self, name: str, params: dict[str, Any]) -> dict[str, Any]:
        """Validate user-supplied fault parameters; raises ``HostError``."""
        allowed = {
            "latency": {"latency_ms", "jitter_ms"},
            "mtu": {"mtu"},
            "packet_loss": {"p", "loss_in", "loss_out"},
            "disconnect": {"rate_per_min"},
        }.get(name, set())
        extra = set(params) - allowed
        if extra:
            raise HostError(
                f"fault {name} does not take {sorted(extra)}; allowed: {sorted(allowed)}"
            )
        out: dict[str, Any] = {}
        for key, value in params.items():
            if key == "mtu":
                lo = self._min_mtu()
                out[key] = _int("mtu", value, lo, MAX_MTU)
            elif key in ("p", "loss_in", "loss_out"):
                out[key] = _number(key, value, 0.0, 1.0)
            elif key in ("latency_ms", "jitter_ms"):
                out[key] = _number(key, value, 0.0, 60_000.0)
            else:  # rate_per_min
                out[key] = _number(key, value, 0.0, 6_000.0)
        return out

    def fault(self, name: str, on: bool, params: dict[str, Any] | None = None) -> None:
        if name not in FAULTS:
            raise HostError(f"unknown fault {name!r}; known: {', '.join(FAULTS)}")
        if params is not None and not isinstance(params, dict):
            raise HostError("fault params must be an object")
        params = self._clean_fault_params(name, dict(params or {})) if on else {}
        try:
            if on:
                if name == "packet_loss" and not params:
                    params = {"p": 0.3}
                if name == "latency" and not params:
                    params = {"latency_ms": 300.0, "jitter_ms": 50.0}
                if name == "mtu" and "mtu" not in params:
                    raise HostError("fault mtu needs a 'mtu' parameter")
                inject = dict(params)
                if name == "disconnect" and "rate_per_min" not in params:
                    inject["now"] = self.now()
                self.link.inject(name, **inject)
                if name != "disconnect" or "rate_per_min" in params:
                    self.active_faults[name] = params
            else:
                self.link.clear(name)
                self.active_faults.pop(name, None)
        except (TypeError, ValueError, KeyError) as e:
            raise HostError(str(e)) from e
        self.publish({"type": "fault", "name": name, "on": on, "params": params})
        self.pump()

    def touch(self, gesture: Any) -> None:
        """Simulate a touch on the device: the spec's ``device_report`` (``button_event``) goes to
        the app on the next ticks, and an event ``touch`` is published for views. Simulated, not
        checked on a real device. Raises ``HostError`` for an unknown touch, a spec without
        button events, or a link that is down."""
        g = str(gesture)
        if g not in TOUCHES:
            raise HostError(f"unknown touch {g!r}; known: {', '.join(TOUCHES)}")
        if not self.twin.can_press():
            raise HostError(f"{self.device_id} has no button_event report in its spec")
        if not self.twin.link_up:
            raise HostError("link is down")
        now = self.now()
        if g == "double":
            self.twin.press("single", now)
            self.twin.press("single", now + DOUBLE_GAP_S)
        else:
            self.twin.press(g, now)
        self.publish({"type": "event", "kind": "touch", "detail": {"gesture": g}})
        self.pump()

    def play(self, name: str | None, speed: float = 1.0, loop: bool = False) -> None:
        if name is None:
            self.player = None
            self.recording_name = None
            self.twin.state.sleep_stage = None
            self.pump()
            self.publish(self.snapshot())
            return
        if name not in self.recordings():
            raise HostError(f"unknown recording {name!r}; known: {', '.join(self.recordings())}")
        assert self.recordings_dir is not None
        rec = load_recording(self.recordings_dir / f"{name}.jsonl")
        self.player = RecordingPlayer(self.twin.state, rec, speed=float(speed), loop=loop)
        self.recording_name = name
        self.player.start(self.now())
        self.pump()
        self.publish(self.snapshot())

    def handle_control(self, msg: dict[str, Any]) -> None:
        """Apply one /control message; raises ``HostError`` when it is invalid."""
        kind = msg.get("type")
        if kind == "set":
            self.set_field(str(msg.get("field")), msg.get("value"))
        elif kind == "fault":
            self.fault(
                str(msg.get("name")),
                bool(msg.get("on", True)),
                msg.get("params")
                or {k: v for k, v in msg.items() if k not in ("type", "name", "on", "params")},
            )
        elif kind == "recording":
            self.play(
                msg.get("name"), speed=msg.get("speed", 1.0), loop=bool(msg.get("loop", False))
            )
        elif kind == "touch":
            self.touch(msg.get("gesture"))
        else:
            raise HostError(f"unknown control message type {kind!r}")


def _number(name: str, value: Any, lo: float, hi: float) -> float:
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise HostError(f"{name} needs a number, got {value!r}")
    try:
        v = float(value)
    except OverflowError as e:
        raise HostError(f"{name} is too large") from e
    if not math.isfinite(v) or not lo <= v <= hi:
        raise HostError(f"{name} must be a number between {lo:g} and {hi:g}")
    return v


def _int(name: str, value: Any, lo: int, hi: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int | float):
        raise HostError(f"{name} needs a number, got {value!r}")
    if isinstance(value, float) and not math.isfinite(value):
        raise HostError(f"{name} must be a finite number")
    try:
        v = int(value)
    except OverflowError as e:
        raise HostError(f"{name} is too large") from e
    if not lo <= v <= hi:
        raise HostError(f"{name} must be between {lo} and {hi}")
    return v


def default_state(seed: int) -> DeviceState:
    return DeviceState.seeded(seed=seed)


def dumps(obj: Any) -> str:
    return json.dumps(obj, separators=(",", ":"), default=list)
