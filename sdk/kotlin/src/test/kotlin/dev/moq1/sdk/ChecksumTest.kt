package dev.moq1.sdk

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ChecksumTest {
    private val codec = Moq1Sdk.codec("band-qc-01")

    @Test
    fun isTheAlgorithmAndRangeNamedInTheSpecWrittenIntoTheLastByte() {
        val fr = codec.framing("packet16") as FixedFraming
        assertEquals("sum8", fr.checksumAlgorithm)
        val bytes = codec.encodeRequest("realtime_start", mapOf("data_type" to "spo2", "action" to "start"))
        var sum = 0
        for (i in fr.checksumCovers.first..fr.checksumCovers.second) sum += bytes.u(i)
        assertEquals(sum % 256, bytes.u(fr.checksumOffset!!))
    }

    @Test
    fun matchesAKnownPacket() {
        assertEquals("03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 03", bytesToHex(codec.encodeRequest("battery")))
    }

    @Test
    fun wrapsAroundAt256() {
        assertEquals(44, checksum(bytesOf(200, 100), "sum8", 0, 1))
    }

    @Test
    fun computesCrc16ModbusPublishedVectors() {
        fun crc(vararg b: Int) = checksum(bytesOf(*b), "crc16-modbus", 0, b.size - 1)
        assertEquals(0xffff, crc())
        assertEquals(0x00ff, crc(0xff))
        assertEquals(0x8081, crc(0xff, 0x01))
        assertEquals(0x70c0, crc(0x00, 0x01))
    }

    @Test
    fun writesTheCrcLittleEndianIntoTheBigDataCheckField() {
        val fr = codec.framing("big_data") as LengthPrefixedFraming
        val magic = fr.magic
        val sleep = codec.command("sleep_history").subcommand!!.value
        // the payload is the one byte ff: its crc is 0x00ff, written low byte first
        assertEquals(
            listOf(magic, sleep, 1, 0, 0xff, 0x00, 0xff),
            fr.frame(magic, sleep, listOf(0xff)).map { it.toInt() and 0xff },
        )
        assertEquals(
            listOf(magic, sleep, 0, 0, 0xff, 0xff),
            fr.frame(magic, sleep, emptyList()).map { it.toInt() and 0xff },
        )
    }

    @Test
    fun isNullForAnAlgorithmTheRuntimeDoesNotKnow() {
        assertNull(checksum(bytesOf(1, 2), "unknown", 0, 1))
    }

    @Test
    fun rejectsAPacketWithABadChecksum() {
        val good = hexToBytes("03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43")
        assertEquals(64L, codec.decode(good).fields["level"])
        val bad = good.copyOf()
        bad[15] = 0x44
        val e = assertThrows(FramingError::class.java) { codec.decode(bad) }
        assertTrue(e.message!!.contains("bad checksum"))
    }

    @Test
    fun rejectsAPacketOfTheWrongLength() {
        val e = assertThrows(FramingError::class.java) { codec.decode(ByteArray(15)) }
        assertTrue(e.message!!.contains("wrong length"))
        assertThrows(FramingError::class.java) { codec.decode(ByteArray(17)) }
    }

    @Test
    fun doesNotWriteOrVerifyAChecksumTheSpecMarksAsUnknown() {
        val spec = syntheticSpec(listOf(command("t", 9, listOf(field("a", 1, "u8")), null)), emptyList(), "unknown")
        val c = Codec(spec)
        val bytes = c.encodeRequest("t", mapOf("a" to 5L))
        assertEquals(0, bytes.u(11))
        val mangled = bytes.copyOf()
        mangled[11] = 99
        assertEquals("t", c.decode(mangled, Direction.REQUEST).command)
    }
}
