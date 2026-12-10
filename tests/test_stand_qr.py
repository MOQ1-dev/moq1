"""Tests for tools/stand/qr.py: the QR encoder used for the stand's printed kit.

The important check is the round trip: read the codewords back out of the finished matrix
(unmask, zigzag read, de-interleave) and require every Reed-Solomon block to have zero
syndromes. That proves the codewords placed in the matrix are valid RS codewords.
"""

from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("stand_qr", ROOT / "tools" / "stand" / "qr.py")
qr = importlib.util.module_from_spec(_spec)
sys.modules["stand_qr"] = qr
_spec.loader.exec_module(qr)

URL = "https://moq1.dev/stand"


# ---------------------------------------------------------------------------
# independent reference data: nothing below is imported from the encoder

# ISO/IEC 18004 table 9, versions 1-10, one row per version:
# (error correction codewords per block, number of blocks) for L, M, Q, H.
ISO_TABLE_9 = {
    1: {"L": (7, 1), "M": (10, 1), "Q": (13, 1), "H": (17, 1)},
    2: {"L": (10, 1), "M": (16, 1), "Q": (22, 1), "H": (28, 1)},
    3: {"L": (15, 1), "M": (26, 1), "Q": (18, 2), "H": (22, 2)},
    4: {"L": (20, 1), "M": (18, 2), "Q": (26, 2), "H": (16, 4)},
    5: {"L": (26, 1), "M": (24, 2), "Q": (18, 4), "H": (22, 4)},
    6: {"L": (18, 2), "M": (16, 4), "Q": (24, 4), "H": (28, 4)},
    7: {"L": (20, 2), "M": (18, 4), "Q": (18, 6), "H": (26, 5)},
    8: {"L": (24, 2), "M": (22, 4), "Q": (22, 6), "H": (26, 6)},
    9: {"L": (30, 2), "M": (22, 5), "Q": (20, 8), "H": (24, 8)},
    10: {"L": (18, 4), "M": (26, 5), "Q": (24, 8), "H": (28, 8)},
}

# alignment pattern centre coordinates (ISO/IEC 18004 annex E), versions 2-10
ISO_ALIGN = {
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
    7: [6, 22, 38],
    8: [6, 24, 42],
    9: [6, 26, 46],
    10: [6, 28, 50],
}

# the eight data mask conditions (ISO/IEC 18004 table 10); i is the row, j the column
REF_MASKS = (
    lambda i, j: (i + j) % 2 == 0,
    lambda i, j: i % 2 == 0,
    lambda i, j: j % 3 == 0,
    lambda i, j: (i + j) % 3 == 0,
    lambda i, j: (i // 2 + j // 3) % 2 == 0,
    lambda i, j: (i * j) % 2 + (i * j) % 3 == 0,
    lambda i, j: ((i * j) % 2 + (i * j) % 3) % 2 == 0,
    lambda i, j: ((i + j) % 2 + (i * j) % 3) % 2 == 0,
)

# GF(256) with the primitive polynomial 0x11d, by log and antilog tables
_EXP = [0] * 512
_LOG = [0] * 256
_x = 1
for _i in range(255):
    _EXP[_i] = _x
    _LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _EXP[_i] = _EXP[_i - 255]


def gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _EXP[_LOG[a] + _LOG[b]]


def ref_raw_data_modules(version: int) -> int:
    """Total modules minus function modules, counted from the symbol's parts."""
    n = 17 + 4 * version
    function = 3 * 64  # three finders with their separators
    function += 31  # two copies of the 15 format bits and the dark module
    function += 2 * (n - 16)  # the two timing patterns between the finders
    if version >= 2:
        k = version // 7 + 2  # alignment centres per axis
        function += 25 * (k * k - 3)  # all patterns but the three at the finders
        function -= 5 * 2 * (k - 2)  # those on the timing line share 5 modules with it
    if version >= 7:
        function += 36  # two 6 x 3 version information blocks
    return n * n - function


def ref_function_mask(version: int) -> list[list[bool]]:
    n = 17 + 4 * version
    f = [[False] * n for _ in range(n)]
    for cx, cy in ((0, 0), (n - 8, 0), (0, n - 8)):  # finder 7 x 7 plus separator = 8 x 8
        for dy in range(8):
            for dx in range(8):
                f[cy + dy][cx + dx] = True
    for i in range(n):  # timing
        f[6][i] = f[i][6] = True
    for i in range(9):  # format strips beside the top-left finder
        f[8][i] = f[i][8] = True
    for i in range(8):  # format strips at the other two finders
        f[8][n - 1 - i] = True
        f[n - 1 - i][8] = True
    # (the dark module is at row n-8, column 8, already covered by the strip above)
    if version >= 2:
        centres = ISO_ALIGN[version]
        for ci, cy in enumerate(centres):
            for cj, cx in enumerate(centres):
                last = len(centres) - 1
                if (ci, cj) in ((0, 0), (0, last), (last, 0)):
                    continue
                for dy in range(-2, 3):
                    for dx in range(-2, 3):
                        f[cy + dy][cx + dx] = True
    if version >= 7:
        for a in range(6):
            for b in range(3):
                f[a][n - 11 + b] = True
                f[n - 11 + b][a] = True
    return f


# ---------------------------------------------------------------------------
# a small independent reader


def _read_format(mods: list[list[bool]]) -> tuple[str, int]:
    size = len(mods)

    def collect(coords: list[tuple[int, int]]) -> int:
        v = 0
        for i, (x, y) in enumerate(coords):
            v |= int(mods[y][x]) << i
        return v

    first = [(8, i) for i in range(6)] + [(8, 7), (8, 8), (7, 8)]
    first += [(14 - i, 8) for i in range(9, 15)]
    second = [(size - 1 - i, 8) for i in range(8)] + [(8, size - 15 + i) for i in range(8, 15)]
    a, b = collect(first), collect(second)
    assert a == b, "the two format copies differ"
    raw = a ^ 0x5412
    rem = raw
    for i in range(14, 9, -1):  # polynomial division by 0x537
        if (rem >> i) & 1:
            rem ^= 0x537 << (i - 10)
    assert rem == 0, "format bits are not a valid BCH codeword"
    data = raw >> 10
    level = {1: "L", 0: "M", 3: "Q", 2: "H"}[data >> 3]
    return level, data & 7


def _syndromes_zero_and_text(code) -> str:
    mods = [row[:] for row in code.modules]
    size = code.size
    level, mask = _read_format(mods)
    assert (level, mask) == (code.ecl, code.mask)
    func = ref_function_mask(code.version)
    bits: list[int] = []
    for right in range(size - 1, 0, -2):
        if right <= 6:  # skip the vertical timing column
            right -= 1
        for vert in range(size):
            for j in range(2):
                x = right - j
                y = size - 1 - vert if ((right + 1) & 2) == 0 else vert
                if not func[y][x]:
                    bit = mods[y][x] ^ REF_MASKS[mask](y, x)
                    bits.append(int(bit))
    assert len(bits) == ref_raw_data_modules(code.version)
    raw_cw = ref_raw_data_modules(code.version) // 8
    cws = [int("".join(map(str, bits[i * 8 : i * 8 + 8])), 2) for i in range(raw_cw)]

    ecc, nb = ISO_TABLE_9[code.version][level]
    short_len = raw_cw // nb
    num_short = nb - raw_cw % nb
    blocks: list[list[int]] = [[] for _ in range(nb)]
    k = 0
    for pos in range(short_len + 1):
        for j in range(nb):
            if pos == short_len - ecc and j < num_short:
                continue
            blocks[j].append(cws[k])
            k += 1
    assert k == raw_cw

    data_bytes: list[int] = []
    for j, blk in enumerate(blocks):
        n_data = short_len - ecc + (0 if j < num_short else 1)
        assert len(blk) == n_data + ecc
        alpha = 1
        for _ in range(ecc):  # evaluate at a^0 .. a^(ecc-1) by Horner
            acc = 0
            for c in blk:
                acc = gf_mul(acc, alpha) ^ c
            assert acc == 0, f"block {j}: non-zero syndrome"
            alpha = gf_mul(alpha, 2)
        data_bytes += blk[:n_data]

    stream = "".join(f"{b:08b}" for b in data_bytes)
    assert stream[:4] == "0100"
    cc_bits = 8 if code.version <= 9 else 16
    n = int(stream[4 : 4 + cc_bits], 2)
    body = stream[4 + cc_bits :]
    return bytes(int(body[8 * q : 8 * q + 8], 2) for q in range(n)).decode("utf-8")


# ---------------------------------------------------------------------------
# reed-solomon reference vectors


def test_rs_hello_world_version_1_m():
    # the widely published "HELLO WORLD" example, alphanumeric mode, version 1-M
    data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17]
    assert qr.rs_remainder(data, 10) == [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]


def test_rs_iso_example_01234567_version_1_m():
    # the ISO/IEC 18004 example, numeric mode "01234567", version 1-M
    data = [16, 32, 12, 86, 97, 128, 236, 17, 236, 17, 236, 17, 236, 17, 236, 17]
    assert qr.rs_remainder(data, 10) == [165, 36, 212, 193, 237, 54, 199, 135, 44, 85]


def test_rs_generator_degree_7():
    # generator polynomial of degree 7 (ISO annex): a^87 a^229 a^146 a^149 a^238 a^102 a^21
    want = [_EXP[e] for e in (87, 229, 146, 149, 238, 102, 21)]
    assert qr.rs_generator(7) == want


def test_encoder_tables_equal_the_literal_iso_table_9():
    for version, rows in ISO_TABLE_9.items():
        for level, (ecc, blocks) in rows.items():
            assert qr.ECC_CODEWORDS_PER_BLOCK[level][version - 1] == ecc, (version, level)
            assert qr.NUM_BLOCKS[level][version - 1] == blocks, (version, level)
    assert all(len(qr.NUM_BLOCKS[lv]) == 10 for lv in "LMQH")


def test_encoder_geometry_equals_the_independent_counts():
    for version in range(1, 11):
        assert qr.num_raw_data_modules(version) == ref_raw_data_modules(version)
        want = ref_function_mask(version)
        assert qr.function_mask(version) == want, version
    assert ref_raw_data_modules(1) == 208 and ref_raw_data_modules(2) == 359  # published totals


def test_encoder_gf_multiply_equals_the_log_table_one():
    for a in range(256):
        for b in range(256):
            assert qr._gf_mul(a, b) == gf_mul(a, b)


def test_encoder_masks_equal_the_iso_conditions():
    for m in range(8):
        for y in range(30):
            for x in range(30):
                assert qr.MASKS[m](x, y) == REF_MASKS[m](y, x), (m, x, y)


# ---------------------------------------------------------------------------
# format and version bits


@pytest.mark.parametrize(
    "ecl,want",
    [("L", 0b111011111000100), ("M", 0b101010000010010), ("Q", 0b011010101011111)]
    + [("H", 0b001011010001001)],
)
def test_format_bits_mask_0_known_values(ecl, want):
    assert qr.format_bits(ecl, 0) == want


def test_version_bits_version_7():
    assert qr.version_bits(7) == 0b000111110010010100


# ---------------------------------------------------------------------------
# capacity


def test_capacity_table():
    assert [qr.byte_capacity(v, "M") for v in (1, 2, 3, 4)] == [14, 26, 42, 62]
    assert [qr.byte_capacity(v, "Q") for v in (1, 2, 3)] == [11, 20, 32]


def test_stand_url_fits_version_2_m_and_version_3_q():
    assert len(URL.encode()) == 22
    assert qr.encode(URL, "M").version == 2
    assert qr.encode(URL, "Q").version == 3


def test_too_long_data_is_rejected():
    with pytest.raises(ValueError):
        qr.encode("x" * 400, "M")
    with pytest.raises(ValueError):
        qr.encode("x", "Z")


# ---------------------------------------------------------------------------
# structure


def _finder_ok(mods, ox, oy):
    for dy in range(7):
        for dx in range(7):
            ring = max(abs(dx - 3), abs(dy - 3))
            if mods[oy + dy][ox + dx] != (ring not in (2,)):
                return False
    return True


@pytest.mark.parametrize("ecl", ["M", "Q"])
def test_structure_of_the_stand_url(ecl):
    code = qr.encode(URL, ecl)
    mods, n = code.modules, code.size
    assert n == code.version * 4 + 17
    assert _finder_ok(mods, 0, 0) and _finder_ok(mods, n - 7, 0) and _finder_ok(mods, 0, n - 7)
    # separators are light
    for i in range(8):
        assert not mods[7][i] and not mods[i][7]
        assert not mods[7][n - 1 - i] and not mods[i][n - 8]
        assert not mods[n - 8][i] and not mods[n - 1 - i][7]
    # timing patterns alternate, starting dark
    for i in range(8, n - 8):
        assert mods[6][i] == (i % 2 == 0)
        assert mods[i][6] == (i % 2 == 0)
    assert mods[n - 8][8] is True  # dark module
    if code.version >= 2:  # alignment pattern at the bottom right
        c = n - 7
        for dy in range(-2, 3):
            for dx in range(-2, 3):
                assert mods[c + dy][c + dx] == (max(abs(dx), abs(dy)) != 1)


@pytest.mark.parametrize("ecl", ["L", "M", "Q", "H"])
@pytest.mark.parametrize("mask", range(8))
def test_format_info_decodes_to_chosen_level_and_mask(ecl, mask):
    code = qr.encode(URL, ecl, mask=mask)
    assert _read_format(code.modules) == (ecl, mask)


def test_auto_mask_has_the_lowest_penalty():
    scores = []
    for m in range(8):
        scores.append(qr.penalty_score(qr.encode(URL, "M", mask=m).modules))
    code = qr.encode(URL, "M")
    assert qr.penalty_score(code.modules) == min(scores)
    assert code.mask == scores.index(min(scores))


def test_penalty_rules_on_tiny_inputs():
    # a flat 21x21 light matrix: every row and column is one run of 21, all 2x2 blocks match,
    # and the balance is as bad as it gets
    flat = [[False] * 21 for _ in range(21)]
    n1 = 42 * (3 + 16)
    n2 = 20 * 20 * 3
    n4 = 90  # 0% dark: k = ceil(|0 - 4410| / 441) - 1 = 9
    assert qr.penalty_score(flat) == n1 + n2 + n4


def test_version_info_for_version_7_and_up():
    code = qr.encode("x" * 120, "M")  # version 7 or higher at level M
    assert code.version >= 7
    n = code.size
    want = qr.version_bits(code.version)
    for copy in (0, 1):
        got = 0
        for i in range(18):
            a, b = n - 11 + i % 3, i // 3
            got |= int(code.modules[b][a] if copy == 0 else code.modules[a][b]) << i
        assert got == want


# ---------------------------------------------------------------------------
# round trip: the placed codewords are valid reed-solomon codewords


@pytest.mark.parametrize("ecl", ["M", "Q"])
def test_round_trip_stand_url(ecl):
    code = qr.encode(URL, ecl)
    assert _syndromes_zero_and_text(code) == URL


@pytest.mark.parametrize("mask", range(8))
def test_round_trip_every_mask(mask):
    assert _syndromes_zero_and_text(qr.encode(URL, "M", mask=mask)) == URL


@pytest.mark.parametrize("version_len", [1, 14, 26, 42, 62, 100, 150, 213])
@pytest.mark.parametrize("ecl", ["L", "M", "Q", "H"])
def test_round_trip_many_versions_and_levels(version_len, ecl):
    text = ("moq1.dev/stand " * 20)[:version_len]
    cap10 = qr.byte_capacity(10, ecl)
    if version_len > cap10:
        pytest.skip("does not fit version 10 at this level")
    code = qr.encode(text, ecl)
    assert _syndromes_zero_and_text(code) == text


def test_round_trip_non_ascii_is_utf8():
    text = "moq1.dev/stand ção"
    assert _syndromes_zero_and_text(qr.encode(text, "M")) == text


def test_a_flipped_data_module_breaks_the_syndrome():
    code = qr.encode(URL, "M")
    func = ref_function_mask(code.version)
    for y in range(code.size):
        for x in range(code.size):
            if not func[y][x]:
                code.modules[y][x] = not code.modules[y][x]
                with pytest.raises(AssertionError):
                    _syndromes_zero_and_text(code)
                return


# ---------------------------------------------------------------------------
# output


def test_svg_path_covers_exactly_the_dark_modules():
    code = qr.encode(URL, "M")
    d = qr.to_path(code, border=4)
    assert d.count("M") == d.count("z")
    # rebuild the dark set from the rects
    import re

    dark = set()
    for m in re.finditer(r"M(\d+) (\d+)h(\d+)v1h-\d+z", d):
        x, y, w = map(int, m.groups())
        dark |= {(x + i - 4, y - 4) for i in range(w)}
    want = {(x, y) for y in range(code.size) for x in range(code.size) if code.modules[y][x]}
    assert dark == want
    svg = qr.to_svg(code)
    assert 'shape-rendering="crispEdges"' in svg and svg.count("<path") == 1
    assert qr.total_size(code) == code.size + 8


def test_cli_prints_an_svg(capsys):
    assert qr.main([URL, "--svg"]) == 0
    assert "<svg" in capsys.readouterr().out
