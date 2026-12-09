"""Bumble / Netsim transport (stub).

TODO: expose the twin as a real BLE peripheral inside the Android emulator through
Netsim, using Bumble. The plan: create a Bumble device with a GATT server built from the spec's
services and characteristics (UUIDs from ``host.twin.codec.chars``), forward GATT writes to
``host.write(char_uuid, data)``, push ``host.add_notify_listener`` outputs as notifications
(chunked at the negotiated MTU minus 3 by the FaultyLink already), serve reads through
``host.read``, and drop the connection on ``host.add_link_listener(up=False)``.

This module must import without Bumble installed: nothing from Bumble is imported at module
level. ``start`` raises ``NotImplementedError`` until the transport is written; ``stop`` is a no-op.
"""

from __future__ import annotations

from moq1.transports.base import Transport, TwinHost


class BumbleNetsimTransport(Transport):
    name = "bumble-netsim"

    def __init__(self, netsim_host: str = "localhost", netsim_port: int = 0):
        self.netsim_host = netsim_host
        self.netsim_port = netsim_port

    async def start(self, host: TwinHost) -> None:
        # TODO: `import bumble` here (lazily), connect to Netsim and advertise the spec's
        # GATT services.
        raise NotImplementedError("the Bumble/Netsim transport is not written yet")

    async def stop(self) -> None:
        """Nothing was started, so there is nothing to release."""
