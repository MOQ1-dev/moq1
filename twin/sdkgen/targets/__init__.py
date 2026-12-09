"""Registry of SDK targets. To add a language: subclass ``Target``, register it here."""

from __future__ import annotations

from moq1.sdkgen.targets.base import Target
from moq1.sdkgen.targets.ts import TsTarget

TARGETS: dict[str, type[Target]] = {"ts": TsTarget}

__all__ = ["TARGETS", "Target", "TsTarget"]
