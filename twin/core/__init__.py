"""Twin core: spec-driven codec, device state, command engine, packet log, client assembler.

Nothing in this package knows a protocol byte; ids, layouts, UUIDs and checksums all come from
the spec dict (``moq1.spec.load_spec``).
"""

from moq1.core.assembler import Assembled, Assembler, AssemblyError, assemble, reassemble
from moq1.core.codec import (
    Codec,
    CodecError,
    Decoded,
    FixedFraming,
    FramingError,
    LengthPrefixedFraming,
    UnknownCommand,
)
from moq1.core.engine import Outgoing, Twin
from moq1.core.faults import FaultConfig, FaultyLink
from moq1.core.packetlog import PacketLog, PacketRecord
from moq1.core.recordings import Recording, RecordingPlayer, load_recording
from moq1.core.state import DeviceClock, DeviceState

__all__ = [
    "Assembled",
    "AssemblyError",
    "Assembler",
    "Codec",
    "CodecError",
    "Decoded",
    "DeviceClock",
    "DeviceState",
    "FaultConfig",
    "FaultyLink",
    "FixedFraming",
    "FramingError",
    "LengthPrefixedFraming",
    "Outgoing",
    "PacketLog",
    "PacketRecord",
    "Recording",
    "RecordingPlayer",
    "Twin",
    "UnknownCommand",
    "assemble",
    "reassemble",
    "load_recording",
]
