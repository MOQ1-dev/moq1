"""Packet log: every packet the twin receives or sends, with a decoded summary."""

from __future__ import annotations

from collections import deque
from collections.abc import Iterator
from dataclasses import asdict, dataclass, field


@dataclass
class PacketRecord:
    ts: str  # device-clock time, ISO 8601
    direction: str  # "in" (app to device), "out" (device to app) or "read" (GATT read)
    char_uuid: str
    hex: str
    command: str | None = None
    kind: str | None = None
    summary: str = ""
    unknown_fields: list[str] = field(default_factory=list)  # confidence: unknown things relied on
    note: str | None = None  # why a packet was ignored, spec edge cases used, warnings

    def to_dict(self) -> dict:
        return asdict(self)

    def add_unknown(self, name: str) -> None:
        if name not in self.unknown_fields:
            self.unknown_fields.append(name)


class PacketLog:
    def __init__(self, maxlen: int = 5000):
        self._records: deque[PacketRecord] = deque(maxlen=maxlen)
        self.total = 0  # records ever added (the deque drops old ones)

    def add(self, record: PacketRecord) -> PacketRecord:
        self._records.append(record)
        self.total += 1
        return record

    def since(self, seen: int) -> list[PacketRecord]:
        """Records added after the first ``seen`` ever added (those still in the log)."""
        new = self.total - seen
        return self.records[-new:] if new > 0 else []

    @property
    def records(self) -> list[PacketRecord]:
        return list(self._records)

    def __iter__(self) -> Iterator[PacketRecord]:
        return iter(self.records)

    def __len__(self) -> int:
        return len(self._records)

    def tail(self, n: int = 20) -> list[PacketRecord]:
        return self.records[-n:]

    def to_dicts(self) -> list[dict]:
        return [r.to_dict() for r in self._records]

    def clear(self) -> None:
        self._records.clear()
