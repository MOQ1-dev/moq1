"""Fault injection between a transport and the twin engine.

``FaultyLink`` wraps a ``Twin`` and applies, with a seeded RNG and caller-supplied (virtual)
time: latency and jitter, MTU limits, packet loss in both directions, disconnects (on demand or
at a random rate), and the state faults low battery, not worn and charging. Every fault event
is written to the twin's packet log (direction ``fault``).

Usage: ``link.send(char, data, now)`` for app writes; ``link.poll(now)`` runs the engine,
streams and timers and returns the notifications due at ``now``.
"""

from __future__ import annotations

import heapq
import math
import random
from dataclasses import dataclass
from typing import Any

from moq1.core.codec import FixedFraming
from moq1.core.engine import Outgoing, Twin

ATT_OVERHEAD = 3  # ATT payload = mtu - 3
DEFAULT_MTU = 23


@dataclass
class FaultConfig:
    latency_ms: float = 0.0
    jitter_ms: float = 0.0
    mtu: int = DEFAULT_MTU
    disconnect_rate_per_min: float = 0.0
    packet_loss_in: float = 0.0  # probability, app to device
    packet_loss_out: float = 0.0  # probability, device to app
    reconnect_after_s: float = 1.0
    charge_pct_per_min: float = 1.0
    charging_link_drop: bool = True  # only used when the spec has a "charging starts" edge case


class FaultyLink:
    def __init__(self, twin: Twin, config: FaultConfig | None = None, seed: int = 0):
        self.twin = twin
        self.config = config or FaultConfig()
        self.rng = random.Random(seed)
        self._writes: list[tuple[float, int, str, bytes]] = []
        self._outs: list[tuple[float, int, Outgoing]] = []
        self._seq = 0
        self._last_in = 0.0
        self._last_out = 0.0
        self._last_poll: float | None = None
        self._now = 0.0
        self._reconnect_at: float | None = None
        self._saved: dict[str, Any] = {}
        self._charge_acc = 0.0
        self.charging = False

    # --- logging

    def _log(self, kind: str, **detail: Any) -> None:
        rec = self.twin._record("fault", "", b"")
        rec.command = kind
        rec.summary = f"fault {kind} " + " ".join(f"{k}={v}" for k, v in detail.items())
        rec.note = "fault injected"

    # --- helpers

    def _payload(self) -> int:
        return self.config.mtu - ATT_OVERHEAD

    def _is_fixed(self, char_uuid: str, notify: bool) -> bool:
        codec = self.twin.codec
        ch = codec.char_by_uuid(char_uuid)
        for f in codec.framings.values():
            ref = f.notify_ref if notify else f.write_ref
            if ch is not None and ref == ch.ref:
                return isinstance(f, FixedFraming)
        return True

    def _delay(self) -> float:
        c = self.config
        jitter = self.rng.uniform(-c.jitter_ms, c.jitter_ms) if c.jitter_ms else 0.0
        return max(0.0, c.latency_ms + jitter) / 1000.0

    def _push_write(self, now: float, char_uuid: str, data: bytes) -> None:
        t = max(now + self._delay(), self._last_in)  # the link keeps order
        self._last_in = t
        self._seq += 1
        heapq.heappush(self._writes, (t, self._seq, char_uuid, data))

    def _push_out(self, now: float, out: Outgoing) -> None:
        t = max(now + self._delay(), self._last_out)
        self._last_out = t
        self._seq += 1
        heapq.heappush(self._outs, (t, self._seq, out))

    def _outbound(self, out: Outgoing, now: float) -> None:
        if self.rng.random() < self.config.packet_loss_out:
            self._log("packet_loss", direction="out", hex=out.data.hex(" ").upper())
            return
        size = self._payload()
        if len(out.data) <= size:
            self._push_out(now, out)
        elif self._is_fixed(out.char_uuid, notify=True):
            self._log("mtu_drop", direction="out", mtu=self.config.mtu, length=len(out.data))
        else:  # variable-length framing: chunk at mtu - 3
            for i in range(0, len(out.data), size):
                self._push_out(now, Outgoing(out.char_uuid, out.data[i : i + size]))

    def _link_down(self) -> None:
        self._writes.clear()
        self._outs.clear()
        self._last_in = self._last_out = 0.0

    # --- app side

    def send(self, char_uuid: str, data: bytes, now: float) -> None:
        """An app write. It reaches the engine after the latency, unless lost or refused."""
        self._now = now
        data = bytes(data)
        if not self.twin.link_up:
            self._log("write_dropped", reason="link down")
            return
        if len(data) > self._payload():
            self._log("mtu_drop", direction="in", mtu=self.config.mtu, length=len(data))
            return
        if self.rng.random() < self.config.packet_loss_in:
            self._log("packet_loss", direction="in", hex=data.hex(" ").upper())
            return
        self._push_write(now, char_uuid, data)

    def poll(self, now: float) -> list[Outgoing]:
        """Advance time: reconnects, random disconnects, charging, writes, streams, delivery."""
        twin, cfg = self.twin, self.config
        dt = 0.0 if self._last_poll is None else max(0.0, now - self._last_poll)
        self._last_poll = self._now = now
        if not twin.link_up:
            if self._reconnect_at is None:
                self._reconnect_at = now + cfg.reconnect_after_s
                self._link_down()
            elif now >= self._reconnect_at:
                twin.reconnect()
                self._reconnect_at = None
                self._log("reconnected")
        p_drop = 1 - math.exp(-cfg.disconnect_rate_per_min * dt / 60)
        may_drop = twin.link_up and cfg.disconnect_rate_per_min > 0 and dt > 0
        if may_drop and self.rng.random() < p_drop:
            self.disconnect(now, reason="random")
        if self.charging:
            self._charge_acc += cfg.charge_pct_per_min * dt / 60
            whole = int(self._charge_acc)
            if whole:
                self._charge_acc -= whole
                twin.state.battery = min(100, twin.state.battery + whole)
        while self._writes and self._writes[0][0] <= now and twin.link_up:
            _, _, char, data = heapq.heappop(self._writes)
            for out in twin.handle_write(char, data):
                self._outbound(out, now)
        if twin.link_up:
            for out in twin.tick(now):
                self._outbound(out, now)
        else:
            self._link_down()
            if self._reconnect_at is None:
                self._reconnect_at = now + cfg.reconnect_after_s  # e.g. after a reboot
        delivered = []
        while self._outs and self._outs[0][0] <= now:
            _, _, out = heapq.heappop(self._outs)
            delivered.append(out)
        return delivered

    # --- faults

    def disconnect(self, now: float | None = None, reason: str = "injected") -> None:
        now = self._now if now is None else now
        self._log("disconnect", reason=reason)
        self.twin.drop_link(f"fault: {reason}")
        self._link_down()
        self._reconnect_at = now + self.config.reconnect_after_s

    def _spec_has_edge_case(self, text: str) -> bool:
        cases = list(self.twin.spec.get("edge_cases") or [])
        for cmd in self.twin.spec.get("commands") or []:
            cases += cmd.get("edge_cases") or []
        return any(text in str(c.get("when", "")).lower() for c in cases)

    def _report_battery(self) -> None:
        """Emit a battery device report if the spec has a ``device_report`` with a battery kind."""
        codec = self.twin.codec
        notif = codec.notifications.get("device_report")
        if notif is None or not self.twin.link_up:
            return
        kinds = {p["kind"]: p for p in (notif.get("response") or {}).get("packets", [])}
        kind = kinds.get("battery")
        if kind is None:
            return
        state = self.twin.state
        mapping = {"level": state.battery, "charging": state.charging}
        values = {f["name"]: mapping[f["name"]] for f in kind["fields"] if f["name"] in mapping}
        self._outbound(self.twin._send("device_report", values, "battery"), self._now)

    def inject(self, name: str, **params: Any) -> None:
        """Turn a fault on. Names: latency, mtu, packet_loss, disconnect, low_battery,
        not_worn, charging."""
        cfg, state = self.config, self.twin.state
        if name == "latency":
            cfg.latency_ms = params.get("latency_ms", 200.0)
            cfg.jitter_ms = params.get("jitter_ms", 0.0)
        elif name == "mtu":
            cfg.mtu = int(params["mtu"])
        elif name == "packet_loss":
            p = params.get("p")
            cfg.packet_loss_in = params.get("loss_in", p if p is not None else 0.0)
            cfg.packet_loss_out = params.get("loss_out", p if p is not None else 0.0)
        elif name == "disconnect":
            if "rate_per_min" in params:
                cfg.disconnect_rate_per_min = float(params["rate_per_min"])
            else:
                self.disconnect(params.get("now"))
                return
        elif name == "low_battery":
            self._saved.setdefault("battery", state.battery)
            state.battery = 5
            state.locked.add("battery")
            self._report_battery()
        elif name == "not_worn":
            self._saved.setdefault("worn", state.worn)
            state.worn = False
            state.locked.add("worn")
        elif name == "charging":
            self._saved.setdefault("charging", state.charging)
            state.charging = self.charging = True
            state.locked.add("charging")
            if cfg.charging_link_drop and self._spec_has_edge_case("charging starts"):
                self.disconnect(reason="charging starts")
        else:
            raise ValueError(f"unknown fault {name!r}")
        self._log("inject", name=name, **params)

    def clear(self, name: str) -> None:
        cfg, state = self.config, self.twin.state
        if name == "latency":
            cfg.latency_ms = cfg.jitter_ms = 0.0
        elif name == "mtu":
            cfg.mtu = DEFAULT_MTU
        elif name == "packet_loss":
            cfg.packet_loss_in = cfg.packet_loss_out = 0.0
        elif name == "disconnect":
            cfg.disconnect_rate_per_min = 0.0
        elif name == "low_battery":
            # never lower a battery that charging raised while the fault was on
            state.battery = max(self._saved.pop("battery", state.battery), state.battery)
            state.locked.discard("battery")
        elif name == "not_worn":
            state.worn = self._saved.pop("worn", True)
            state.locked.discard("worn")
        elif name == "charging":
            state.charging = self.charging = False
            self._saved.pop("charging", None)
            state.locked.discard("charging")
        else:
            raise ValueError(f"unknown fault {name!r}")
        self._log("clear", name=name)
