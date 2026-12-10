// Unknown and garbled packets: the runtime must fail with its own error types, never with a stray
// exception, and never loop or read past the data.
package dev.moq1.sdk

import java.util.Random
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class GarbledTest {
    private val spec = Moq1Sdk.deviceSpec("band-qc-01")
    private val codec = Codec(spec)

    private fun failure(type: Class<out CodecError>, block: () -> Unit): String = assertThrows(type) { block() }.message!!

    @Test
    fun namesAnUnknownCommandByte() {
        val known = spec.commands.mapNotNull { it.id }.toSet()
        var unused = 1
        while (unused in known || spec.notifications.any { it.id == unused }) unused++
        val packet = withChecksum(unused, *IntArray(15))
        val message = failure(UnknownCommand::class.java) { codec.decode(packet) }
        assertTrue(message.contains("unknown command byte"))
    }

    @Test
    fun rejectsEmptyAndTruncatedInput() {
        failure(FramingError::class.java) { codec.decode(ByteArray(0)) }
        failure(FramingError::class.java) { codec.decode(ByteArray(3)) }
        failure(FramingError::class.java) { codec.decode(ByteArray(0), Direction.RESPONSE, "big_data") }
    }

    @Test
    fun rejectsALengthPrefixedMessageWithAWrongMagicOrAWrongLength() {
        val good = codec.encodeResponse("sleep_history", mapOf("day_count" to 0L))
        codec.decode(good, Direction.RESPONSE, "big_data")
        val wrongMagic = good.copyOf()
        wrongMagic[0] = 1
        assertTrue(failure(FramingError::class.java) { codec.decode(wrongMagic, Direction.RESPONSE, "big_data") }.contains("bad magic"))
        val short = good.copyOfRange(0, good.size - 1)
        assertTrue(failure(FramingError::class.java) { codec.decode(short, Direction.RESPONSE, "big_data") }.contains("wrong length"))
    }

    @Test
    fun rejectsARecordThatRunsPastTheEndOfTheData() {
        val good =
            codec.encodeResponse(
                "sleep_history",
                mapOf(
                    "day_count" to 1L,
                    "days" to listOf(mapOf("days_ago" to 0L, "day_bytes" to 4L, "sleep_start" to 1L, "sleep_end" to 2L)),
                ),
            )
        val lying = good.copyOf()
        lying[6] = 2 // claim one more night than the payload holds
        failure(CodecError::class.java) { codec.decode(lying, Direction.RESPONSE, "big_data") }
    }

    @Test
    fun reportsAnUnknownEnumByteAsTheNumberNotAnError() {
        val packet = codec.encodeResponse("realtime_start", mapOf("data_type" to 99L))
        val d = codec.decode(packet)
        assertEquals("realtime_start", d.command)
        assertEquals(99L, d.fields["data_type"])
    }

    @Test
    fun refusesToEncodeAnUnknownCommandOrARequestLessAnswer() {
        assertTrue(failure(CodecError::class.java) { codec.encodeRequest("no_such_command") }.contains("no command or notification"))
        assertTrue(failure(CodecError::class.java) { codec.encodeResponse("blink") }.contains("no answer packet"))
    }

    @Test
    fun failsWithACodecErrorForAnUnknownCharacteristicOrFraming() {
        failure(CodecError::class.java) { codec.characteristic("nope.write") }
        failure(CodecError::class.java) { codec.decode(ByteArray(16), Direction.RESPONSE, "nope") }
    }

    // --- fuzz: random packets never escape with a foreign error

    private val random = Random(7)

    private fun attempt(bytes: ByteArray, direction: Direction, framing: String? = null) {
        try {
            codec.decode(bytes, direction, framing)
        } catch (e: CodecError) {
            // the contract: a decode fails with the runtime's own error type
        }
    }

    @Test
    fun sixteenBytePacketsWithAValidChecksumBothDirections() {
        val fixedIds =
            (spec.commands + spec.notifications)
                .filter { (it.framing ?: spec.defaultFraming) == spec.defaultFraming && it.id != null }
                .map { it.id!! }
        for (n in 0 until 1500) {
            val body = IntArray(15) { random.nextInt(256) }
            if (n % 2 == 0) body[0] = fixedIds[random.nextInt(fixedIds.size)]
            val packet = withChecksum(*body, 0)
            attempt(packet, Direction.RESPONSE)
            attempt(packet, Direction.REQUEST)
        }
    }

    @Test
    fun bigDataMessagesWithAConsistentHeaderAndRandomPayload() {
        val fr = codec.framing("big_data") as LengthPrefixedFraming
        for (n in 0 until 400) {
            val len = random.nextInt(90)
            val payload = IntArray(len) { random.nextInt(256) }
            val sub = spec.commands.first { it.name == if (n % 2 == 0) "sleep_history" else "spo2_history" }
            val message = bytesOf(fr.magic, sub.subcommand!!.value, len and 255, len shr 8, 0, 0, *payload)
            attempt(message, Direction.RESPONSE, "big_data")
            attempt(message, Direction.REQUEST, "big_data")
        }
    }

    @Test
    fun theReassemblerSurvivesRandomChunks() {
        val asm = codec.reassembler("big_data")
        for (n in 0 until 300) {
            asm.feed(ByteArray(random.nextInt(25)) { random.nextInt(256).toByte() })
            assertTrue(asm.pending < asm.maxPayload + 10)
        }
    }
}
