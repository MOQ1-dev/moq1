"""Registry of SDK targets. To add a language: subclass ``Target``, register it here.

``moq1 sdk`` without ``--target`` renders every target, in this order.
"""

from __future__ import annotations

from moq1.sdkgen.targets.base import Target
from moq1.sdkgen.targets.kotlin import KotlinTarget
from moq1.sdkgen.targets.ts import TsTarget
from moq1.sdkgen.targets.vectors import VectorsTarget

TARGETS: dict[str, type[Target]] = {
    "ts": TsTarget,
    "kotlin": KotlinTarget,
    "vectors": VectorsTarget,
}

__all__ = ["TARGETS", "KotlinTarget", "Target", "TsTarget", "VectorsTarget"]
