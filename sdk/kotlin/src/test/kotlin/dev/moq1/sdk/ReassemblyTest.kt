// Big-data (length-prefixed) channel: messages arrive in notification-sized chunks.
package dev.moq1.sdk

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class ReassemblyTest {
    private val codec = Moq1Sdk.codec("band-qc-01")

    private fun night(daysAgo: Long) =
        mapOf(
            "days_ago" to daysAgo,
            "day_bytes" to 12L, // 4 plus 2 per stage entry
            "sleep_start" to 1380L,
            "sleep_end" to 420L,
            "stages" to
                listOf(
                    mapOf("stage" to "light", "minutes" to 60L),
                    mapOf("stage" to "deep", "minutes" to 90L),
                    mapOf("stage" to "rem", "minutes" to 60L),
                    mapOf("stage" to "awake", "minutes" to 10L),
                ),
        )

    private fun sleepMessage(nights: Int): ByteArray =
        codec.encodeResponse(
            "sleep_history",
            mapOf("day_count" to nights.toLong(), "days" to (0 until nights).map { night(it.toLong()) }),
        )

    private fun chunks(data: ByteArray, size: Int): List<ByteArray> =
        (data.indices step size).map { data.copyOfRange(it, minOf(it + size, data.size)) }

    @Test
    fun encodesTheHeaderWithTheLengthAndTheCrcOfThePayloadInTheCheckField() {
        val msg = sleepMessage(1)
        val fr = codec.framing("big_data")
        assertEquals("length-prefixed", fr.kind)
        assertEquals(msg.size - 6, msg.u(2)) // length field (little-endian low byte)
        val payload = msg.copyOfRange(6, msg.size)
        val crc = checksum(payload, "crc16-modbus", 0, payload.size - 1)!!
        assertEquals(listOf(crc and 255, crc shr 8), listOf(msg.u(4), msg.u(5))) // little-endian
        assertTrue(crc != 0)
    }

    @Test
    fun reassemblesAMessageFrom20ByteChunksAndDecodesIt() {
        val msg = sleepMessage(3)
        assertEquals(6 + 1 + 3 * 14, msg.size)
        val parts = chunks(msg, 20)
        assertEquals(listOf(20, 20, 9), parts.map { it.size })
        val asm = codec.reassembler("big_data")
        assertTrue(asm.feed(parts[0]).isEmpty())
        assertEquals(20, asm.pending)
        assertTrue(asm.feed(parts[1]).isEmpty())
        val done = asm.feed(parts[2])
        assertEquals(1, done.size)
        assertEquals(0, asm.pending)
        assertArrayEquals(msg, done[0])

        val d = codec.decode(done[0], Direction.RESPONSE, "big_data")
        assertEquals("sleep_history", d.command)
        assertEquals(3L, d.fields["day_count"])
        @Suppress("UNCHECKED_CAST")
        val days = d.fields["days"] as List<Map<String, Any?>>
        assertEquals(listOf(0L, 1L, 2L), days.map { it["days_ago"] })
        @Suppress("UNCHECKED_CAST")
        val stages = days[2]["stages"] as List<Map<String, Any?>>
        assertEquals(listOf("light", "deep", "rem", "awake"), stages.map { it["stage"] })
        assertTrue(d.warnings.isEmpty()) // the check field is right
    }

    @Test
    fun acceptsAWrongCheckFieldOnDecodeAndReportsAWarning() {
        val msg = sleepMessage(1).copyOf()
        msg[4] = (msg[4].toInt() xor 1).toByte()
        val d = codec.decode(msg, Direction.RESPONSE, "big_data")
        assertEquals("sleep_history", d.command)
        assertTrue(Regex("check=0x[0-9a-f]{4} differs from crc16-modbus").containsMatchIn(d.warnings.joinToString(" ")))
    }

    @Test
    fun worksOneByteAtATimeAndPicksTheFramingFromTheCharacteristic() {
        val msg = sleepMessage(2)
        val asm = codec.reassembler()
        val out = ArrayList<ByteArray>()
        for (b in msg) out.addAll(asm.feed(byteArrayOf(b)))
        assertEquals(1, out.size)
        val notify = codec.notifyCharacteristic("big_data")
        assertEquals("big_data.notify", notify.ref)
        assertEquals("sleep_history", codec.decodeFrom(notify.uuid, out[0]).command)
    }

    @Test
    fun splitsTwoMessagesBackToBackAndDropsNoiseBeforeTheMagicByte() {
        val a = sleepMessage(1)
        val b = sleepMessage(2)
        val stream = bytesOf(1, 2, 3) + a + b
        val out = codec.reassemble(chunks(stream, 7), "big_data")
        assertEquals(listOf(a.size, b.size), out.map { it.size })
    }

    @Test
    fun throwsWhenTheMessageIsIncomplete() {
        val msg = sleepMessage(2)
        assertThrows(AssemblyError::class.java) { codec.reassemble(chunks(msg.copyOfRange(0, 30), 20), "big_data") }
        val e = assertThrows(AssemblyError::class.java) { codec.reassemble(emptyList(), "big_data") }
        assertTrue(e.message!!.contains("incomplete"))
    }

    @Test
    fun dropsAHeaderThatDeclaresAnAbsurdLengthAndResyncs() {
        val good = sleepMessage(1)
        val garbage = good.copyOfRange(0, 6)
        garbage[2] = -1
        garbage[3] = -1 // declares 65535 payload bytes
        val asm = codec.reassembler("big_data")
        val out = asm.feed(garbage + good)
        assertEquals(1, asm.dropped)
        assertEquals(1, out.size)
        assertArrayEquals(good, out[0])
    }

    @Test
    fun roundTripsTheSpo2BlocksARecordSizeOfItsOwn() {
        val hours = (0 until 24).map { h -> mapOf("min" to (90L + h % 5), "max" to 99L) }
        val msg = codec.encodeResponse("spo2_history", mapOf("blocks" to listOf(mapOf("days_ago" to 1L, "hours" to hours))))
        assertEquals(6 + 49, msg.size)
        val d = codec.decode(msg, Direction.RESPONSE, "big_data")
        @Suppress("UNCHECKED_CAST")
        val blocks = d.fields["blocks"] as List<Map<String, Any?>>
        assertEquals(1, blocks.size)
        assertEquals(hours, blocks[0]["hours"])
    }

    @Test
    fun decodesARequestOnTheBigDataWriteCharacteristic() {
        val req = codec.encodeRequest("sleep_history")
        val write = codec.writeCharacteristic("big_data")
        val d = codec.decodeFrom(write.uuid, req)
        assertEquals("sleep_history", d.command)
        assertEquals("request", d.kind)
    }
}
