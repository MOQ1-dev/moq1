// Every field type the schema allows, on a made-up spec: the runtime knows no protocol.
package dev.moq1.sdk

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

private class Trip(val codec: Codec, val bytes: ByteArray, val decoded: Map<String, Any?>)

private fun roundTrip(fields: List<FieldSpec>, values: Map<String, Any?>): Trip {
    val codec = Codec(syntheticSpec(listOf(command("t", 9, fields, fields))))
    val bytes = codec.encodeResponse("t", values)
    return Trip(codec, bytes, codec.decode(bytes).fields)
}

private fun slice(b: ByteArray, from: Int, to: Int): List<Int> = (from until to).map { b.u(it) }

private fun message(block: () -> Unit): String = assertThrows(CodecError::class.java) { block() }.message!!

class FieldsTest {
    @Test
    fun honoursTheFramingByteOrderAndAPerFieldOverride() {
        val t = roundTrip(listOf(field("a", 1, "u16"), field("b", 3, "u16", endian = "little")), mapOf("a" to 258L, "b" to 258L))
        assertEquals(listOf(1, 2, 2, 1), slice(t.bytes, 1, 5))
        assertEquals(mapOf<String, Any?>("a" to 258L, "b" to 258L), t.decoded)
    }

    @Test
    fun handlesU24U32AndSignedValues() {
        val values = mapOf<String, Any?>("a" to 16777215L, "b" to 4294967295L, "c" to -2L, "d" to -128L)
        val t = roundTrip(listOf(field("a", 1, "u24"), field("b", 4, "u32"), field("c", 8, "i16"), field("d", 10, "i8")), values)
        assertEquals(values, t.decoded)
    }

    @Test
    fun acceptsAnyNumberTypeWhenEncoding() {
        val t = roundTrip(listOf(field("a", 1, "u8"), field("b", 2, "u16")), mapOf("a" to 7, "b" to 300.0))
        assertEquals(mapOf<String, Any?>("a" to 7L, "b" to 300L), t.decoded)
    }

    @Test
    fun rejectsAValueThatDoesNotFitAWrongTypeAndAnUnknownField() {
        val codec = Codec(syntheticSpec(listOf(command("t", 9, listOf(field("a", 1, "u8")), null))))
        assertThrows(CodecError::class.java) { codec.encodeRequest("t", mapOf("a" to 256L)) }
        assertThrows(CodecError::class.java) { codec.encodeRequest("t", mapOf("a" to -1L)) }
        assertThrows(CodecError::class.java) { codec.encodeRequest("t", mapOf("a" to "x")) }
        assertTrue(message { codec.encodeRequest("t", mapOf("nope" to 1L)) }.contains("unknown field"))
    }

    @Test
    fun checksTheDeclaredRange() {
        val codec = Codec(syntheticSpec(listOf(command("t", 9, listOf(field("a", 1, "u8", range = listOf(0.0, 100.0))), null))))
        assertTrue(message { codec.encodeRequest("t", mapOf("a" to 101L)) }.contains("outside range [0, 100]"))
        assertEquals(100, codec.encodeRequest("t", mapOf("a" to 100L)).u(1))
    }

    @Test
    fun scaleMultipliesOnDecodeAndDividesOnEncodeRoundingHalfToEven() {
        val t = roundTrip(listOf(field("a", 1, "u8", scale = 0.5)), mapOf("a" to 10L))
        assertEquals(20, t.bytes.u(1))
        assertEquals(mapOf<String, Any?>("a" to 10.0), t.decoded)
        val half = listOf(field("a", 1, "u8", scale = 1.0))
        assertEquals(2, roundTrip(half, mapOf("a" to 2.5)).bytes.u(1))
        assertEquals(4, roundTrip(half, mapOf("a" to 3.5)).bytes.u(1))
    }

    private val mixed =
        listOf(
            field("d", 1, "bcd"),
            field("b", 2, "bool"),
            field("e", 3, "enum", values = mapOf("1" to "one", "7" to "seven")),
            field("f", 4, "flags", bits = mapOf("0" to "low", "3" to "mid")),
        )

    @Test
    fun bcdBoolEnumAndFlagsRoundTripNames() {
        val t = roundTrip(mixed, mapOf("d" to 42L, "b" to true, "e" to "seven", "f" to listOf("mid", "low")))
        assertEquals(listOf(66, 1, 7, 9), slice(t.bytes, 1, 5))
        assertEquals(mapOf<String, Any?>("d" to 42L, "b" to true, "e" to "seven", "f" to listOf("low", "mid")), t.decoded)
    }

    @Test
    fun showsAnUnlistedEnumValueAsTheNumberAndAnUnnamedBitAsBitN() {
        val codec = Codec(syntheticSpec(listOf(command("t", 9, mixed, mixed))))
        val d = codec.decode(withChecksum(9, 0, 0, 5, 16, 0, 0, 0, 0, 0, 0, 0))
        assertEquals(5L, d.fields["e"])
        assertEquals(listOf("bit4"), d.fields["f"])
        assertEquals(16, codec.encodeRequest("t", mapOf("f" to listOf("bit4"))).u(4))
    }

    @Test
    fun rejectsBadBcdDigitsBcdValuesUnknownEnumNamesAndUnknownFlags() {
        val codec = Codec(syntheticSpec(listOf(command("t", 9, mixed, mixed))))
        assertTrue(message { codec.decode(withChecksum(9, 0x1a, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)) }.contains("BCD"))
        assertThrows(CodecError::class.java) { codec.encodeRequest("t", mapOf("d" to 100L)) }
        assertTrue(message { codec.encodeRequest("t", mapOf("e" to "nine")) }.contains("not one of ['one', 'seven']"))
        assertTrue(message { codec.encodeRequest("t", mapOf("f" to listOf("nope"))) }.contains("unknown flag 'nope'"))
    }

    @Test
    fun padsAndTrimsUtf8KeepsRawBytesFillsConsts() {
        val fields = listOf(field("t", 1, "utf8", length = 4), field("r", 5, "bytes", length = 2), field("k", 7, "u8", constValue = 77))
        val t = roundTrip(fields, mapOf("t" to "ab", "r" to bytesOf(1, 2)))
        assertEquals("61 62 00 00 01 02 4D", bytesToHex(t.bytes.copyOfRange(1, 8)))
        assertEquals("ab", t.decoded["t"])
        assertArrayEquals(bytesOf(1, 2), t.decoded["r"] as ByteArray)
        assertEquals(77L, t.decoded["k"])
        val codec = Codec(syntheticSpec(listOf(command("t", 9, fields, fields))))
        assertTrue(message { codec.encodeRequest("t", mapOf("t" to "toolong")) }.contains("exceed length"))
    }

    @Test
    fun warnsWhenAConstDiffersAndStillAcceptsThePacket() {
        val fields = listOf(field("k", 1, "u8", constValue = 7))
        val codec = Codec(syntheticSpec(listOf(command("t", 9, fields, fields))))
        val d = codec.decode(withChecksum(9, 8, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0))
        assertEquals(8L, d.fields["k"])
        assertEquals(listOf("k=8 differs from const 7 (accepted)"), d.warnings)
    }

    @Test
    fun arraysWithAFixedCountOrACountField() {
        val fields =
            listOf(
                field("n", 1, "u8"),
                field("xs", 2, "array", item = "u16", countFrom = "n"),
                field("ys", 8, "array", item = "u8", count = 2),
            )
        val t = roundTrip(fields, mapOf("xs" to listOf(1L, 2L, 3L), "ys" to listOf(9L, 8L)))
        assertEquals(3, t.bytes.u(1)) // count filled from the data
        assertEquals(mapOf<String, Any?>("n" to 3L, "xs" to listOf(1L, 2L, 3L), "ys" to listOf(9L, 8L)), t.decoded)
        val codec = Codec(syntheticSpec(listOf(command("t", 9, fields, fields))))
        assertTrue(message { codec.encodeRequest("t", mapOf("ys" to listOf(1L))) }.contains("needs 2 items"))
    }

    @Test
    fun recordsWithAFixedSizeAndACountField() {
        val fields =
            listOf(
                field("n", 1, "u8"),
                field("rows", 2, "records", countFrom = "n", recordSize = 2, fields = listOf(field("a", 0, "u8"), field("b", 1, "u8"))),
            )
        val rows = listOf(mapOf("a" to 1L, "b" to 2L), mapOf("a" to 3L, "b" to 4L))
        val t = roundTrip(fields, mapOf("rows" to rows))
        assertEquals(mapOf<String, Any?>("n" to 2L, "rows" to rows), t.decoded)
    }

    @Test
    fun recordsWithASizeTakenFromAFieldOfTheRecordWithAnAdjustment() {
        val fields =
            listOf(
                field(
                    "rows", 1, "records", count = 2, recordSizeFrom = "len", recordSizeAdjust = 1,
                    fields = listOf(field("len", 0, "u8"), field("x", 1, "u8")),
                ),
            )
        val codec = Codec(syntheticSpec(listOf(command("t", 9, fields, fields))))
        // record 1: len 1 -> size 2, record 2 starts at 3
        val d = codec.decode(withChecksum(9, 1, 7, 1, 8, 0, 0, 0, 0, 0, 0, 0))
        assertEquals(listOf(mapOf("len" to 1L, "x" to 7L), mapOf("len" to 1L, "x" to 8L)), d.fields["rows"])
    }

    @Test
    fun aNestedGroupSizedByTheEnclosingRecord() {
        val fields =
            listOf(
                field(
                    "rows", 1, "records", count = 1, recordSizeFrom = "len", recordSizeAdjust = 1,
                    fields =
                        listOf(
                            field("len", 0, "u8"),
                            field(
                                "steps", 1, "records", lengthFrom = "len", lengthAdjust = 0, recordSize = 2,
                                fields = listOf(field("p", 0, "u8"), field("q", 1, "u8")),
                            ),
                        ),
                ),
            )
        val codec = Codec(syntheticSpec(listOf(command("t", 9, fields, fields))))
        val d = codec.decode(withChecksum(9, 4, 1, 2, 3, 4, 0, 0, 0, 0, 0, 0))
        assertEquals(
            listOf(mapOf("len" to 4L, "steps" to listOf(mapOf("p" to 1L, "q" to 2L), mapOf("p" to 3L, "q" to 4L)))),
            d.fields["rows"],
        )
    }

    @Test
    fun readsAUtf8FieldWithoutALengthUpToTheEndOfThePayload() {
        val fields = listOf(field("t", 1, "utf8"))
        val codec = Codec(syntheticSpec(listOf(command("t", 9, fields, fields))))
        assertEquals("hi", codec.decode(withChecksum(9, 104, 105, 0, 0, 0, 0, 0, 0, 0, 0, 0)).fields["t"])
    }

    @Test
    fun messagesReadLikePython() {
        assertEquals("\"it's\"", messageRepr("it's"))
        assertEquals("[True, None, 3, 2.5]", messageRepr(listOf(true, null, 3L, 2.5)))
        assertEquals("b'\\x01A'", messageRepr(bytesOf(1, 65)))
        assertEquals("1e-05", messageRepr(0.00001))
        assertEquals("300", messageRepr(300.0)) // a whole-number float reads as an int
    }
}
