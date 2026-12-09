"""Client-side assembly of multi-packet answers, driven by the spec's ``multi_packet`` block.

Rules read from the spec (``mode: sequence``):
- ``index_field`` ``kind.field``: the packets that carry an index count up by one;
- ``count_field`` ``kind.field``: how many packets there are; when that kind is also the index
  kind, the count covers the indexed packets only (first index 0); otherwise it counts every
  packet before and including the indexed ones (a header takes index 0);
- ``end_condition`` ``packet_index == packet_count - 1``: the last packet ends the answer;
- a ``no_data`` packet kind as the first packet is a complete, empty answer.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from moq1.core.codec import Codec, Decoded

END_CONDITION = "packet_index == packet_count - 1"
_FIXED_END = re.compile(r"^packet_index == (\d+)\b")


class AssemblyError(ValueError):
    """Packets arrived out of order, were missing, or do not belong to the command."""


@dataclass
class Assembled:
    command: str
    no_data: bool
    packets: list[Decoded] = field(default_factory=list)
    by_kind: dict[str, list[dict[str, Any]]] = field(default_factory=dict)
    # Array fields concatenated in packet order; scalar fields of kinds that occur once.
    merged: dict[str, Any] = field(default_factory=dict)


def _split(ref: str) -> tuple[str, str]:
    kind, _, name = ref.partition(".")
    return kind, name


class Assembler:
    """Feed packets one at a time; ``feed`` returns True when the answer is complete."""

    def __init__(self, codec: Codec, command: str, framing: str | None = None):
        cmd = codec.command(command)
        resp = cmd.get("response") or {}
        mp = resp.get("multi_packet")
        if not resp.get("packets") or not mp:
            raise AssemblyError(f"{command} does not have a multi-packet answer")
        if mp.get("mode") != "sequence":
            raise AssemblyError(f"{command}: multi_packet mode {mp.get('mode')!r} is not supported")
        cond = str(mp.get("end_condition", ""))
        self._end_index: int | None = None
        if cond != END_CONDITION:
            m = _FIXED_END.match(cond)  # e.g. "packet_index == 4 (one client stops there)"
            if not m or "count_field" in mp:
                raise AssemblyError(f"{command}: unsupported end_condition {cond!r}")
            self._end_index = int(m.group(1))
        self.codec = codec
        self.command = command
        self.framing = framing
        self.index_kind, self.index_name = _split(mp["index_field"])
        self.count_kind, self.count_name = _split(mp.get("count_field", ""))
        self._indexed_kinds = {
            p["kind"]
            for p in resp["packets"]
            if any(f["name"] == self.index_name for f in p.get("fields", []))
        }
        # kinds that open an answer (a header): not indexed and not no_data
        self._lead_kinds = {
            p["kind"] for p in resp["packets"] if p["kind"] not in self._indexed_kinds
        } - {"no_data"}
        self.packets: list[Decoded] = []
        self.no_data = False
        self.done = False
        self._count: int | None = None
        self._expected: int | None = None

    def feed(self, packet: bytes) -> bool:
        if self.done:
            raise AssemblyError(f"{self.command}: packet after the end of the answer")
        d = self.codec.decode(packet, "response", framing=self.framing)
        if d.command != self.command:
            raise AssemblyError(f"expected {self.command} packet, got {d.command}")
        if d.kind == "no_data":
            if self.packets:
                raise AssemblyError(f"{self.command}: no_data packet in the middle of an answer")
            self.packets.append(d)
            self.no_data = self.done = True
            return True
        if not self.packets and self._lead_kinds and d.kind not in self._lead_kinds:
            raise AssemblyError(
                f"{self.command}: answer must start with one of {sorted(self._lead_kinds)}, "
                f"got {d.kind!r} (missing header?)"
            )
        before = len(self.packets)
        self.packets.append(d)
        if d.kind == self.count_kind and self.count_name in d.values:
            self._count = int(d.values[self.count_name])
        if d.kind in self._indexed_kinds:
            idx = int(d.values[self.index_name])
            if self._expected is None:
                self._expected = 0 if self.count_kind == self.index_kind else before
            if idx != self._expected:
                raise AssemblyError(
                    f"{self.command}: out of order, "
                    f"expected packet index {self._expected}, got {idx}"
                )
            self._expected += 1
            last = self._count - 1 if self._count is not None else self._end_index
            if last is not None and idx == last:
                self.done = True
        return self.done

    def result(self) -> Assembled:
        if not self.done:
            got = self._expected if self._expected is not None else 0
            raise AssemblyError(
                f"{self.command}: incomplete, got {len(self.packets)} packet(s), "
                f"next index {got}, expected count {self._count}"
            )
        out = Assembled(self.command, self.no_data, list(self.packets))
        kind_counts: dict[str, int] = {}
        for d in self.packets:
            kind_counts[d.kind] = kind_counts.get(d.kind, 0) + 1
            out.by_kind.setdefault(d.kind, []).append(d.values)
        for d in self.packets:
            for k, v in d.values.items():
                if isinstance(v, list):
                    if v and isinstance(v[0], dict):
                        continue
                    out.merged.setdefault(k, []).extend(v)
                elif kind_counts[d.kind] == 1:
                    out.merged.setdefault(k, v)
        return out


def assemble(
    codec: Codec, command: str, packets: list[bytes], framing: str | None = None
) -> Assembled:
    """Assemble a complete answer; raises ``AssemblyError`` when it is wrong or incomplete."""
    asm = Assembler(codec, command, framing)
    for p in packets:
        asm.feed(p)
    return asm.result()


def reassemble(codec: Codec, chunks: list[bytes], framing: str = "big_data") -> list[bytes]:
    """Join notification chunks of a length-prefixed framing into complete messages.

    Raises ``AssemblyError`` when bytes are left over (a chunk is missing) or nothing completes.
    """
    fr = codec.framings[framing]
    asm = fr.reassembler()  # type: ignore[attr-defined]
    out: list[bytes] = []
    for c in chunks:
        out += asm.feed(c)
    if asm.pending or not out:
        raise AssemblyError(f"{framing}: incomplete message, {asm.pending} byte(s) left over")
    return out
