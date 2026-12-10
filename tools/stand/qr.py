#!/usr/bin/env python3
"""A small QR Code (Model 2) encoder in pure python, standard library only.

Scope: byte mode, error correction levels L, M, Q and H, versions 1-10 (picked automatically),
all 8 masks with the standard penalty score, format and version information with their BCH
codes. The output is a matrix of booleans (True is a dark module) or one SVG path.

Used by tools/stand/make_kit.py to print the stand's QR codes without any online service.
tests/test_stand_qr.py checks the structure and that the placed codewords are valid
Reed-Solomon codewords.

Usage: uv run python tools/stand/qr.py TEXT [--ecl M|Q|L|H] [--svg]
"""

from __future__ import annotations

import argparse
import sys
from dataclasses import dataclass

MIN_VERSION = 1
MAX_VERSION = 10

# error correction level -> (2-bit format indicator, index into the tables below)
ECL_FORMAT_BITS = {"L": 1, "M": 0, "Q": 3, "H": 2}

# error correction codewords per block and number of blocks, versions 1..10 (ISO/IEC 18004 table 9)
ECC_CODEWORDS_PER_BLOCK = {
    "L": (7, 10, 15, 20, 26, 18, 20, 24, 30, 18),
    "M": (10, 16, 26, 18, 24, 16, 18, 22, 22, 26),
    "Q": (13, 22, 18, 26, 18, 24, 18, 22, 20, 24),
    "H": (17, 28, 22, 16, 22, 28, 26, 26, 24, 28),
}
NUM_BLOCKS = {
    "L": (1, 1, 1, 1, 1, 2, 2, 2, 2, 4),
    "M": (1, 1, 1, 2, 2, 4, 4, 4, 5, 5),
    "Q": (1, 1, 2, 2, 4, 4, 6, 6, 8, 8),
    "H": (1, 1, 2, 4, 4, 4, 5, 6, 8, 8),
}

# penalty weights (ISO/IEC 18004 section 7.8.3)
PENALTY_N1 = 3
PENALTY_N2 = 3
PENALTY_N3 = 40
PENALTY_N4 = 10

PAD_BYTES = (0xEC, 0x11)


@dataclass
class QrCode:
    version: int
    ecl: str
    mask: int
    modules: list[list[bool]]  # modules[y][x], True is dark

    @property
    def size(self) -> int:
        return len(self.modules)


# ---------------------------------------------------------------------------
# Reed-Solomon over GF(256), polynomial 0x11D


def _gf_mul(x: int, y: int) -> int:
    z = 0
    for i in range(7, -1, -1):
        z = (z << 1) ^ ((z >> 7) * 0x11D)
        z ^= ((y >> i) & 1) * x
    return z


def rs_generator(degree: int) -> list[int]:
    """Coefficients (highest power first, leading 1 omitted) of prod (x - a^i), i < degree."""
    result = [0] * (degree - 1) + [1]
    root = 1
    for _ in range(degree):
        for j in range(degree):
            result[j] = _gf_mul(result[j], root)
            if j + 1 < degree:
                result[j] ^= result[j + 1]
        root = _gf_mul(root, 0x02)
    return result


def rs_remainder(data: list[int], degree: int) -> list[int]:
    """The `degree` error correction bytes for `data`."""
    gen = rs_generator(degree)
    result = [0] * degree
    for b in data:
        factor = b ^ result.pop(0)
        result.append(0)
        for i, coef in enumerate(gen):
            result[i] ^= _gf_mul(coef, factor)
    return result


# ---------------------------------------------------------------------------
# capacity


def num_raw_data_modules(version: int) -> int:
    result = (16 * version + 128) * version + 64
    if version >= 2:
        num_align = version // 7 + 2
        result -= (25 * num_align - 10) * num_align - 55
        if version >= 7:
            result -= 36
    return result


def num_data_codewords(version: int, ecl: str) -> int:
    i = version - 1
    return num_raw_data_modules(version) // 8 - ECC_CODEWORDS_PER_BLOCK[ecl][i] * NUM_BLOCKS[ecl][i]


def _char_count_bits(version: int) -> int:
    return 8 if version <= 9 else 16


def byte_capacity(version: int, ecl: str) -> int:
    """How many bytes of byte-mode data fit in this version and level."""
    bits = num_data_codewords(version, ecl) * 8 - 4 - _char_count_bits(version)
    return bits // 8


# ---------------------------------------------------------------------------
# data bits and codewords


def _append_bits(buf: list[int], value: int, length: int) -> None:
    for i in range(length - 1, -1, -1):
        buf.append((value >> i) & 1)


def make_data_codewords(data: bytes, version: int, ecl: str) -> list[int]:
    capacity_bits = num_data_codewords(version, ecl) * 8
    bits: list[int] = []
    _append_bits(bits, 0b0100, 4)  # byte mode
    _append_bits(bits, len(data), _char_count_bits(version))
    for b in data:
        _append_bits(bits, b, 8)
    if len(bits) > capacity_bits:
        raise ValueError("data too long for this version")
    _append_bits(bits, 0, min(4, capacity_bits - len(bits)))  # terminator
    bits.extend([0] * (-len(bits) % 8))
    pad = 0
    while len(bits) < capacity_bits:
        _append_bits(bits, PAD_BYTES[pad % 2], 8)
        pad += 1
    return [int("".join(map(str, bits[i : i + 8])), 2) for i in range(0, len(bits), 8)]


def add_ecc_and_interleave(data: list[int], version: int, ecl: str) -> list[int]:
    i = version - 1
    num_blocks = NUM_BLOCKS[ecl][i]
    ecc_len = ECC_CODEWORDS_PER_BLOCK[ecl][i]
    raw_codewords = num_raw_data_modules(version) // 8
    num_short = num_blocks - raw_codewords % num_blocks
    short_len = raw_codewords // num_blocks
    blocks: list[list[int]] = []
    k = 0
    for j in range(num_blocks):
        n = short_len - ecc_len + (0 if j < num_short else 1)
        dat = data[k : k + n]
        k += n
        ecc = rs_remainder(dat, ecc_len)
        if j < num_short:
            dat = dat + [0]  # placeholder, skipped when interleaving
        blocks.append(dat + ecc)
    out: list[int] = []
    for pos in range(len(blocks[0])):
        for j, blk in enumerate(blocks):
            if pos != short_len - ecc_len or j >= num_short:
                out.append(blk[pos])
    return out


# ---------------------------------------------------------------------------
# matrix


def alignment_positions(version: int) -> list[int]:
    if version == 1:
        return []
    num_align = version // 7 + 2
    size = version * 4 + 17
    step = (version * 8 + num_align * 3 + 5) // (num_align * 4 - 4) * 2
    result = [size - 7 - i * step for i in range(num_align - 1)] + [6]
    result.reverse()
    return result


def format_bits(ecl: str, mask: int) -> int:
    """15 format bits: 5 data bits, 10 BCH bits (poly 0x537), xor 0x5412."""
    data = (ECL_FORMAT_BITS[ecl] << 3) | mask
    rem = data
    for _ in range(10):
        rem = (rem << 1) ^ ((rem >> 9) * 0x537)
    return ((data << 10) | rem) ^ 0x5412


def version_bits(version: int) -> int:
    """18 version bits: 6 data bits, 12 BCH bits (poly 0x1F25). Only used from version 7."""
    rem = version
    for _ in range(12):
        rem = (rem << 1) ^ ((rem >> 11) * 0x1F25)
    return (version << 12) | rem


class _Matrix:
    def __init__(self, version: int) -> None:
        self.version = version
        self.size = version * 4 + 17
        self.modules = [[False] * self.size for _ in range(self.size)]
        self.is_function = [[False] * self.size for _ in range(self.size)]
        self._draw_function_patterns()

    def _set(self, x: int, y: int, dark: bool) -> None:
        self.modules[y][x] = dark
        self.is_function[y][x] = True

    def _draw_function_patterns(self) -> None:
        size = self.size
        for i in range(size):  # timing patterns
            self._set(6, i, i % 2 == 0)
            self._set(i, 6, i % 2 == 0)
        self._draw_finder(3, 3)
        self._draw_finder(size - 4, 3)
        self._draw_finder(3, size - 4)
        pos = alignment_positions(self.version)
        n = len(pos)
        for i in range(n):
            for j in range(n):
                if (i == 0 and j == 0) or (i == 0 and j == n - 1) or (i == n - 1 and j == 0):
                    continue
                self._draw_alignment(pos[i], pos[j])
        self.draw_format_bits("L", 0)  # reserves the format areas; redrawn after masking
        self._draw_version()

    def _draw_finder(self, cx: int, cy: int) -> None:
        for dy in range(-4, 5):
            for dx in range(-4, 5):
                xx, yy = cx + dx, cy + dy
                if 0 <= xx < self.size and 0 <= yy < self.size:
                    self._set(xx, yy, max(abs(dx), abs(dy)) not in (2, 4))

    def _draw_alignment(self, cx: int, cy: int) -> None:
        for dy in range(-2, 3):
            for dx in range(-2, 3):
                self._set(cx + dx, cy + dy, max(abs(dx), abs(dy)) != 1)

    def draw_format_bits(self, ecl: str, mask: int) -> None:
        bits = format_bits(ecl, mask)
        size = self.size

        def bit(i: int) -> bool:
            return (bits >> i) & 1 == 1

        for i in range(0, 6):
            self._set(8, i, bit(i))
        self._set(8, 7, bit(6))
        self._set(8, 8, bit(7))
        self._set(7, 8, bit(8))
        for i in range(9, 15):
            self._set(14 - i, 8, bit(i))
        for i in range(0, 8):
            self._set(size - 1 - i, 8, bit(i))
        for i in range(8, 15):
            self._set(8, size - 15 + i, bit(i))
        self._set(8, size - 8, True)  # the always-dark module

    def _draw_version(self) -> None:
        if self.version < 7:
            return
        bits = version_bits(self.version)
        for i in range(18):
            dark = (bits >> i) & 1 == 1
            a = self.size - 11 + i % 3
            b = i // 3
            self._set(a, b, dark)
            self._set(b, a, dark)

    def place_codewords(self, codewords: list[int]) -> None:
        total_bits = len(codewords) * 8
        i = 0
        for right in range(self.size - 1, 0, -2):
            if right <= 6:  # skip the vertical timing column
                right -= 1
            for vert in range(self.size):
                for j in range(2):
                    x = right - j
                    upward = ((right + 1) & 2) == 0
                    y = self.size - 1 - vert if upward else vert
                    if not self.is_function[y][x] and i < total_bits:
                        self.modules[y][x] = (codewords[i >> 3] >> (7 - (i & 7))) & 1 == 1
                        i += 1
        if i != total_bits:
            raise AssertionError("codeword placement did not use every bit")

    def apply_mask(self, mask: int) -> None:
        fn = MASKS[mask]
        for y in range(self.size):
            for x in range(self.size):
                if not self.is_function[y][x] and fn(x, y):
                    self.modules[y][x] = not self.modules[y][x]


MASKS = (
    lambda x, y: (x + y) % 2 == 0,
    lambda x, y: y % 2 == 0,
    lambda x, y: x % 3 == 0,
    lambda x, y: (x + y) % 3 == 0,
    lambda x, y: (x // 3 + y // 2) % 2 == 0,
    lambda x, y: x * y % 2 + x * y % 3 == 0,
    lambda x, y: (x * y % 2 + x * y % 3) % 2 == 0,
    lambda x, y: ((x + y) % 2 + x * y % 3) % 2 == 0,
)


def function_mask(version: int) -> list[list[bool]]:
    """True where a module belongs to a function pattern (not data). Used by the tests."""
    return _Matrix(version).is_function


def penalty_score(modules: list[list[bool]]) -> int:
    """The four penalty rules of ISO/IEC 18004 section 7.8.3 (N1 runs, N2 blocks, N3 finder-like
    patterns with a 4-module light border, N4 dark/light balance)."""
    size = len(modules)
    score = 0
    lines = ["".join("1" if m else "0" for m in row) for row in modules]
    lines += ["".join("1" if modules[y][x] else "0" for y in range(size)) for x in range(size)]
    for line in lines:
        run = 1
        for k in range(1, size):
            if line[k] == line[k - 1]:
                run += 1
            else:
                if run >= 5:
                    score += PENALTY_N1 + (run - 5)
                run = 1
        if run >= 5:
            score += PENALTY_N1 + (run - 5)
        padded = "0000" + line + "0000"
        for pat in ("10111010000", "00001011101"):
            start = 0
            while True:
                k = padded.find(pat, start)
                if k < 0:
                    break
                score += PENALTY_N3
                start = k + 1
    for y in range(size - 1):
        for x in range(size - 1):
            c = modules[y][x]
            if c == modules[y][x + 1] == modules[y + 1][x] == modules[y + 1][x + 1]:
                score += PENALTY_N2
    dark = sum(sum(row) for row in modules)
    total = size * size
    k = (abs(dark * 20 - total * 10) + total - 1) // total - 1
    score += k * PENALTY_N4
    return score


# ---------------------------------------------------------------------------
# public api


def encode(
    text: str | bytes, ecl: str = "M", mask: int | None = None, min_version: int = MIN_VERSION
) -> QrCode:
    """Encode `text` (utf-8) in byte mode. The smallest version that fits is used; when `mask` is
    None the mask with the lowest penalty score is used (ties go to the lowest number)."""
    if ecl not in ECL_FORMAT_BITS:
        raise ValueError(f"unknown error correction level: {ecl}")
    data = text.encode("utf-8") if isinstance(text, str) else bytes(text)
    for version in range(min_version, MAX_VERSION + 1):
        if len(data) <= byte_capacity(version, ecl):
            break
    else:
        raise ValueError(f"data too long: {len(data)} bytes does not fit version 10 at level {ecl}")
    codewords = add_ecc_and_interleave(make_data_codewords(data, version, ecl), version, ecl)

    best: tuple[int, int, list[list[bool]]] | None = None
    masks = range(8) if mask is None else [mask]
    for m in masks:
        mat = _Matrix(version)
        mat.place_codewords(codewords)
        mat.apply_mask(m)
        mat.draw_format_bits(ecl, m)
        p = penalty_score(mat.modules)
        if best is None or p < best[0]:
            best = (p, m, mat.modules)
    assert best is not None
    return QrCode(version=version, ecl=ecl, mask=best[1], modules=best[2])


def to_path(qr: QrCode, border: int = 4) -> str:
    """One SVG path `d` attribute: a rect per horizontal run of dark modules, in module units,
    with `border` quiet-zone modules around."""
    parts: list[str] = []
    for y, row in enumerate(qr.modules):
        x = 0
        while x < qr.size:
            if row[x]:
                start = x
                while x < qr.size and row[x]:
                    x += 1
                parts.append(f"M{start + border} {y + border}h{x - start}v1h-{x - start}z")
            else:
                x += 1
    return "".join(parts)


def total_size(qr: QrCode, border: int = 4) -> int:
    return qr.size + 2 * border


def to_svg(qr: QrCode, border: int = 4, module_px: int = 10) -> str:
    n = total_size(qr, border)
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n} {n}" '
        f'width="{n * module_px}" height="{n * module_px}" shape-rendering="crispEdges">'
        f'<rect width="{n}" height="{n}" fill="#fff"/>'
        f'<path d="{to_path(qr, border)}" fill="#000"/></svg>'
    )


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="encode text as a QR code")
    ap.add_argument("text")
    ap.add_argument("--ecl", default="M", choices=sorted(ECL_FORMAT_BITS))
    ap.add_argument("--svg", action="store_true", help="print an svg instead of text art")
    args = ap.parse_args(argv)
    qr = encode(args.text, args.ecl)
    if args.svg:
        print(to_svg(qr))
    else:
        print(f"version {qr.version}, level {qr.ecl}, mask {qr.mask}")
        for row in qr.modules:
            print("".join("##" if m else "  " for m in row))
    return 0


if __name__ == "__main__":
    sys.exit(main())
