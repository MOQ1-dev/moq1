"""Transports: ways an app can reach the twin (WebSocket now, BLE peripheral via Bumble later).

A transport only moves bytes between a client and a ``TwinHost``; the engine, fault injection
and recordings live in ``moq1.core`` and need no change for a new transport.
"""

from moq1.transports.base import Transport, TwinHost

__all__ = ["Transport", "TwinHost"]
