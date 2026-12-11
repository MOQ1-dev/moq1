"""Fixtures for spec tests: a tiny platform and device tree built in tmp_path.

The tiny platform uses 8-byte packets (command, 6 payload bytes, sum8 checksum) so the hex
examples are short. Bytes here are test data, not protocol facts.
"""

from __future__ import annotations

import copy
import os
from datetime import datetime
from pathlib import Path

import pytest
import yaml

from moq1.core import Codec, DeviceClock, DeviceState, Twin
from moq1.spec import load_spec

SRC = ["community-src"]
ROOT = Path(__file__).resolve().parent.parent
PLATFORM = ROOT / "platforms" / "qc-wireless" / "platform.yaml"
DEVICE = ROOT / "devices" / "band" / "band-qc-01" / "device.yaml"
HOST_NOW = datetime(2026, 12, 8, 10, 30, 45)


def hx(text: str) -> bytes:
    return bytes.fromhex(text)


def pkt(*body: int, size: int = 8) -> str:
    """Hex packet: given bytes, zero padding, then the sum8 checksum as the last byte."""
    data = list(body) + [0] * (size - 1 - len(body))
    return " ".join(f"{b:02X}" for b in [*data, sum(data) & 0xFF])


def fld(name: str, offset: int, type_: str, **extra) -> dict:
    out = {"name": name, "offset": offset, "type": type_, "confidence": "community", "source": SRC}
    out.update(extra)
    return out


def tiny_platform() -> dict:
    return {
        "schema_version": 1,
        "kind": "platform",
        "id": "tp",
        "name": "tiny platform",
        "summary": "Small platform used by the tests.",
        "sources": {
            "community-src": {"kind": "community", "title": "A community client"},
            "verify-src": {"kind": "verification", "title": "Real-device capture"},
        },
        "gatt": {
            "services": [
                {
                    "name": "uart",
                    "uuid": "6e40fff0-b5a3-f393-e0a9-e50e24dcca9e",
                    "confidence": "community",
                    "source": SRC,
                    "characteristics": [
                        {
                            "name": "write",
                            "uuid": "6e400002-b5a3-f393-e0a9-e50e24dcca9e",
                            "role": "write",
                            "confidence": "community",
                            "source": SRC,
                        },
                        {
                            "name": "notify",
                            "uuid": "6e400003-b5a3-f393-e0a9-e50e24dcca9e",
                            "role": "notify",
                            "confidence": "community",
                            "source": SRC,
                        },
                    ],
                }
            ]
        },
        "default_framing": "small",
        "framings": {
            "small": {
                "kind": "fixed",
                "packet_length": 8,
                "command_offset": 0,
                "payload": {"offset": 1, "length": 6},
                "padding": 0,
                "byte_order": "little",
                "write": "uart.write",
                "notify": "uart.notify",
                "checksum": {
                    "algorithm": "sum8",
                    "offset": 7,
                    "covers": [0, 6],
                    "confidence": "community",
                    "source": SRC,
                },
                "confidence": "community",
                "source": SRC,
            },
            "long": {
                "kind": "length-prefixed",
                "magic": 0xBC,
                "header": [
                    fld("magic", 0, "u8"),
                    fld("data_id", 1, "u8"),
                    fld("length", 2, "u16"),
                ],
                "length_field": "length",
                "header_length": 4,
                "byte_order": "little",
                "write": "uart.write",
                "notify": "uart.notify",
                "checksum": {"algorithm": "unknown", "confidence": "unknown", "source": SRC},
                "confidence": "community",
                "source": SRC,
            },
        },
        "commands": [
            {
                "name": "ping",
                "id": 0x01,
                "summary": "Read a level.",
                "direction": "app-to-device",
                "request": {"fields": []},
                "response": {"fields": [fld("level", 1, "u8", range=[0, 100])]},
                "examples": [
                    {"name": "level 64", "request": pkt(0x01), "response": [pkt(0x01, 0x40)]}
                ],
                "confidence": "community",
                "source": SRC,
            },
            {
                "name": "setup",
                "id": 0x02,
                "summary": "Set a mode and a minute.",
                "direction": "app-to-device",
                "request": {
                    "fields": [
                        fld("mode", 1, "enum", values={1: "fast", 2: "slow"}),
                        fld("magic", 2, "u8", const=0x05),
                        fld("minute", 3, "bcd", range=[0, 59]),
                        fld("count", 4, "u16", range=[0, 1000]),
                    ]
                },
                "response": {"none": True, "confidence": "community", "source": SRC},
                "examples": [{"name": "slow", "request": pkt(0x02, 0x02, 0x05, 0x45, 0xE8, 0x03)}],
                "confidence": "community",
                "source": SRC,
            },
            {
                "name": "history",
                "id": 0x03,
                "summary": "Multi-packet answer.",
                "direction": "app-to-device",
                "request": {"fields": []},
                "response": {
                    "packets": [
                        {
                            "kind": "header",
                            "match": {"offset": 1, "equals": 0xF0},
                            "fields": [fld("count", 2, "u8")],
                            "confidence": "community",
                            "source": SRC,
                        },
                        {
                            "kind": "item",
                            "match": {"default": True},
                            "fields": [fld("value", 1, "u8", range=[0, 10])],
                            "confidence": "community",
                            "source": SRC,
                        },
                    ],
                    "multi_packet": {
                        "mode": "sequence",
                        "description": "A header, then items.",
                        "confidence": "community",
                        "source": SRC,
                    },
                },
                "examples": [
                    {
                        "name": "two items",
                        "request": pkt(0x03),
                        "response": [pkt(0x03, 0xF0, 0x02), pkt(0x03, 0x07)],
                    }
                ],
                "confidence": "community",
                "source": SRC,
            },
            {
                "name": "big",
                "id": 0x05,
                "framing": "long",
                "summary": "Length-prefixed answer.",
                "direction": "app-to-device",
                "request": {"fields": []},
                "response": {"fields": [fld("blob", 0, "bytes")]},
                "examples": [
                    {
                        "name": "three bytes",
                        "request": "BC 05 00 00",
                        "response": ["BC 05 03 00 AA BB CC"],
                    }
                ],
                "confidence": "community",
                "source": SRC,
            },
            {
                "name": "firmware",
                "summary": "Read the firmware text.",
                "transport": "gatt-read",
                "characteristic": "info.firmware",
                "direction": "app-to-device",
                "response": {"fields": [fld("text", 0, "utf8")]},
                "confidence": "community",
                "source": SRC,
            },
        ],
        "notifications": [],
    }


def tiny_device() -> dict:
    return {
        "schema_version": 1,
        "kind": "device",
        "id": "dev-01",
        "name": "tiny device",
        "summary": "Device used by the tests.",
        "extends": "tp",
        "category": "band",
        "maker": "maker-a",
        "status": "twin-only",
        "features": ["battery"],
        "commands": [
            {
                "name": "flash",
                "id": 0x0F,
                "summary": "Flash a light.",
                "direction": "app-to-device",
                "request": {"fields": []},
                "response": {"none": True, "confidence": "community", "source": SRC},
                "examples": [{"name": "flash", "request": pkt(0x0F)}],
                "confidence": "community",
                "source": SRC,
            }
        ],
    }


class Tree:
    """A spec tree under tmp_path; mutate ``platform`` / ``device`` dicts, then ``write()``."""

    def __init__(self, root: Path):
        self.root = root
        self.platform = tiny_platform()
        # a readable characteristic for the gatt-read command
        self.platform["gatt"]["services"].append(
            {
                "name": "info",
                "uuid": "0000180a-0000-1000-8000-00805f9b34fb",
                "confidence": "community",
                "source": SRC,
                "characteristics": [
                    {
                        "name": "firmware",
                        "uuid": "00002a26-0000-1000-8000-00805f9b34fb",
                        "role": "read",
                        "confidence": "community",
                        "source": SRC,
                    }
                ],
            }
        )
        self.device = tiny_device()

    @property
    def platform_path(self) -> Path:
        return self.root / "platforms" / self.platform["id"] / "platform.yaml"

    @property
    def device_path(self) -> Path:
        return self.root / "devices" / "band" / "dev-01" / "device.yaml"

    def cmd(self, name: str) -> dict:
        return next(c for c in self.platform["commands"] if c["name"] == name)

    def write(self, platform_dir: str | None = None, device_dir: str | None = None) -> Tree:
        pdir = self.root / "platforms" / (platform_dir or "tp")
        pdir.mkdir(parents=True, exist_ok=True)
        (pdir / "platform.yaml").write_text(
            yaml.safe_dump(copy.deepcopy(self.platform), sort_keys=False), encoding="utf-8"
        )
        ddir = self.root / "devices" / "band" / (device_dir or "dev-01")
        ddir.mkdir(parents=True, exist_ok=True)
        (ddir / "device.yaml").write_text(
            yaml.safe_dump(copy.deepcopy(self.device), sort_keys=False), encoding="utf-8"
        )
        return self


@pytest.fixture
def tree(tmp_path: Path) -> Tree:
    return Tree(tmp_path)


# --- twin fixtures (real platform spec, frozen clock)


@pytest.fixture(scope="session")
def spec():
    return load_spec(DEVICE)  # the merged band-qc-01 spec (platform + device)


@pytest.fixture
def codec(spec):
    return Codec(spec)


@pytest.fixture
def make_twin(spec):
    """Factory: an empty (unseeded) twin with a frozen clock and a controllable monotonic time."""

    def factory(seeded: bool = False, **state_kwargs):
        clock = DeviceClock(lambda: HOST_NOW)
        state = DeviceState.seeded(host_now=lambda: HOST_NOW) if seeded else DeviceState()
        state.clock = clock
        for k, v in state_kwargs.items():
            setattr(state, k, v)
        t = [0.0]
        twin = Twin(spec, state=state, monotonic=lambda: t[0])
        twin.time = t  # type: ignore[attr-defined]
        return twin

    return factory


@pytest.fixture
def twin(make_twin):
    return make_twin()


# --- the host's wall clock (the twin's day and the verifier's set_time both read it)

# every module of the package that calls ``datetime.now()`` for local wall-clock time
WALL_CLOCK_MODULES = ("moq1.core.state", "moq1.device.verify", "moq1.device.cli")
MIDDAY = datetime(2026, 12, 8, 12, 0, 0)


def pin_wall_clock(monkeypatch, at: datetime) -> type[datetime]:
    """Make ``datetime.now()`` in those modules start at ``at`` and keep ticking from there.

    Real elapsed time is added, as libfaketime's start-at mode does, so code that waits on the
    clock still sees time pass. Returns the stand-in class so a test can read the same clock.
    """
    shift = at - datetime.now()

    class PinnedDatetime(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.now(tz) + shift

    for name in WALL_CLOCK_MODULES:
        monkeypatch.setattr(f"{name}.datetime", PinnedDatetime)
    return PinnedDatetime


def pytest_addoption(parser):
    parser.addoption(
        "--wall-clock",
        metavar="HH:MM",
        default=os.environ.get("MOQ1_TEST_CLOCK"),
        help="run every test as if the host clock read this local time today "
        "(also MOQ1_TEST_CLOCK); in-process code only, not the twin or MCP subprocesses; "
        "used to check the suite just after and before midnight",
    )


def pytest_configure(config):
    value = config.getoption("--wall-clock")
    if value:
        try:
            datetime.strptime(value, "%H:%M")
        except ValueError:
            raise pytest.UsageError(f"--wall-clock wants HH:MM, got {value!r}") from None


@pytest.fixture(autouse=True)
def no_held_peripheral_lookup(monkeypatch):
    """Tests never ask CoreBluetooth for peripherals the mac holds: the default lookup of the
    bleak client finds nothing. A test that wants the fallback injects its own lookup."""

    async def nothing(_service_uuid):
        return []

    monkeypatch.setattr("moq1.device.bleak_client.retrieve_connected_darwin", nothing)


@pytest.fixture(autouse=True)
def wall_clock(request, monkeypatch):
    """``--wall-clock HH:MM`` runs every test as if the host clock read that local time today.

    Only in-process code is pinned (subprocesses such as ``moq1 mcp`` keep the real clock).
    Unset (the default, and CI), nothing is patched. Used to check the suite at 00:05 and 23:55.
    """
    value = request.config.getoption("--wall-clock")
    if not value:
        return None
    hm = datetime.strptime(value, "%H:%M")
    at = datetime.now().replace(hour=hm.hour, minute=hm.minute, second=0, microsecond=0)
    return pin_wall_clock(monkeypatch, at)


@pytest.fixture
def midday(monkeypatch, wall_clock):
    """Pin the host clock to a fixed midday, for tests whose twin data depends on the hour.

    Just after local midnight the seeded twin has no readings yet for "today".
    """
    return pin_wall_clock(monkeypatch, MIDDAY)
