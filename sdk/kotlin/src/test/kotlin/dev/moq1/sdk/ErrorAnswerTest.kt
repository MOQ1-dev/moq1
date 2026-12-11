// A device may set the spec's error flag on the command byte of an answer. decode does not read such
// a packet (it throws UnknownCommand); errorAnswer recognises it without throwing.
package dev.moq1.sdk

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ErrorAnswerTest {
    private val spec = Moq1Sdk.deviceSpec("band-qc-01")
    private val codec = Codec(spec)
    private val framing = codec.framing(codec.defaultFraming) as FixedFraming

    private fun flagged(command: String): ByteArray {
        val none = codec.command(command).response?.none == true
        val bytes = if (none) codec.encodeRequest(command) else codec.encodeResponse(command)
        bytes[framing.commandOffset] = (bytes[framing.commandOffset].toInt() or framing.errorFlagMask).toByte()
        val sum = checksum(bytes, framing.checksumAlgorithm, framing.checksumCovers.first, framing.checksumCovers.second)!!
        bytes[framing.checksumOffset!!] = sum.toByte()
        return bytes
    }

    @Test
    fun takesTheMaskFromTheSpec() {
        assertTrue(framing.errorFlagMask > 0)
    }

    @Test
    fun namesTheCommandWhoseAnswerCarriesTheFlag() {
        val packet = flagged("realtime_start")
        assertThrows(UnknownCommand::class.java) { codec.decode(packet) }
        val found = codec.errorAnswer(packet)
        assertEquals("realtime_start", found?.command)
        assertEquals(codec.command("realtime_start").id, found?.id)
        assertEquals("realtime_keepalive", codec.errorAnswer(flagged("realtime_keepalive"))?.command)
    }

    @Test
    fun isNullForANormalAnswerABadChecksumAndGarbage() {
        assertNull(codec.errorAnswer(codec.encodeResponse("realtime_start")))
        val bad = flagged("realtime_start")
        bad[bad.size - 1] = (bad[bad.size - 1] + 1).toByte()
        assertNull(codec.errorAnswer(bad))
        assertNull(codec.errorAnswer(ByteArray(3)))
        assertNull(codec.errorAnswer(ByteArray(0)))
    }
}
