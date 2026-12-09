"""Request values taken from the spec's own examples (never typed in by hand).

``moq1 device record`` and ``moq1 device verify`` send requests whose field values come from the
examples in the merged spec: the example's hex is decoded with the codec and the decoded values
are encoded again. That keeps every byte the host sends traceable to the spec.
"""

from __future__ import annotations

from collections.abc import Callable
from typing import Any

from moq1.core.codec import Codec


def request_values(
    codec: Codec,
    command: str,
    accept: Callable[[dict[str, Any]], bool] | None = None,
) -> dict[str, Any] | None:
    """Field values of the first example request of ``command`` that ``accept`` allows.

    Returns None when the command has no usable example (none, none that decodes, or none that
    ``accept`` allows).
    """
    cmd = codec.command(command)
    for ex in cmd.get("examples") or []:
        text = ex.get("request")
        if not text:
            continue
        try:
            decoded = codec.decode(bytes.fromhex(text), "request", framing=cmd.get("framing"))
        except Exception:  # an example that does not decode is the validator's business
            continue
        if decoded.command != command:
            continue
        if accept is None or accept(decoded.values):
            return dict(decoded.values)
    return None
