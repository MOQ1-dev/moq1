package dev.moq1.sample

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

class ProtocolTest {
    private fun hex(s: String): ByteArray =
        s.split(" ").map { it.toInt(16).toByte() }.toByteArray()

    @Test
    fun batteryRequestMatchesSpecExample() {
        assertArrayEquals(
            hex("03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 03"),
            Protocol.batteryRequest(),
        )
    }

    @Test
    fun realtimeStartRequestMatchesSpecExample() {
        assertArrayEquals(
            hex("69 01 01 00 00 00 00 00 00 00 00 00 00 00 00 6B"),
            Protocol.realtimeRequest(Protocol.DATA_TYPE_HEART_RATE, Protocol.ACTION_START),
        )
    }

    @Test
    fun parsesBatteryAnswer() {
        val battery = Protocol.parseBattery(hex("03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43"))
        assertEquals(Protocol.Battery(64, false), battery)
    }

    @Test
    fun parsesRealtimeAnswer() {
        val rt = Protocol.parseRealtime(hex("69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2"))
        assertNotNull(rt)
        assertEquals(Protocol.Realtime(Protocol.DATA_TYPE_HEART_RATE, 0, 72), rt)
    }

    @Test
    fun rejectsBadChecksum() {
        assertNull(Protocol.parseBattery(hex("03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 44")))
        assertNull(Protocol.parseRealtime(hex("69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B3")))
        assertFalse(Protocol.isValid(hex("03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 44")))
    }

    @Test
    fun rejectsWrongLength() {
        assertNull(Protocol.parseBattery(hex("03 40 00 43")))
        assertNull(Protocol.parseRealtime(ByteArray(17)))
    }

    @Test
    fun recognisesAnErrorAnswerToTheLiveStartAndDoesNotParseIt() {
        val flagged = Protocol.packet(Protocol.CMD_REALTIME_START or Protocol.ERROR_FLAG_MASK)
        assertEquals(true, Protocol.isErrorAnswerToRealtime(flagged))
        assertNull(Protocol.parseRealtime(flagged))
        // a normal answer, another command with the flag, and a bad checksum are not it
        assertFalse(Protocol.isErrorAnswerToRealtime(Protocol.packet(Protocol.CMD_REALTIME_START)))
        assertFalse(Protocol.isErrorAnswerToRealtime(Protocol.packet(Protocol.CMD_BATTERY or Protocol.ERROR_FLAG_MASK)))
        val bad = flagged.copyOf()
        bad[15] = (bad[15] + 1).toByte()
        assertFalse(Protocol.isErrorAnswerToRealtime(bad))
    }

    @Test
    fun rejectsOtherCommand() {
        assertNull(Protocol.parseBattery(hex("69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2")))
    }
}
