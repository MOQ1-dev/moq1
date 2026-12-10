// Multi-packet answers: header, indexed packets, no-data, out-of-order and incomplete answers.
package dev.moq1.sdk

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class AssemblyTest {
    private val codec = Moq1Sdk.codec("band-qc-01")

    private fun stepSlot(index: Long, count: Long, steps: Long): ByteArray =
        codec.encodeResponse(
            "steps_history",
            mapOf(
                "year" to 26L, "month" to 12L, "day" to 8L, "slot" to 4 + index, "packet_index" to index,
                "packet_count" to count, "calories" to 0L, "steps" to steps, "distance" to 5L,
            ),
            "slot",
        )

    private fun stepsHeader(count: Long): ByteArray =
        codec.encodeResponse("steps_history", mapOf("packet_count" to count, "calorie_scale_flag" to false), "header")

    private fun failure(block: () -> Unit): String = assertThrows(AssemblyError::class.java) { block() }.message!!

    @Test
    fun assemblesACompleteAnswer() {
        val asm = codec.assembler("steps_history")
        assertFalse(asm.feed(stepsHeader(2)))
        assertFalse(asm.feed(stepSlot(0, 2, 10)))
        assertTrue(asm.feed(stepSlot(1, 2, 20)))
        val out = asm.result()
        assertFalse(out.noData)
        assertEquals(listOf("header", "slot", "slot"), out.packets.map { it.kind })
        assertEquals(listOf(10L, 20L), out.byKind["slot"]!!.map { it["steps"] })
        assertEquals(2L, out.merged["packet_count"])
    }

    @Test
    fun worksThroughTheCodecHelper() {
        val out = codec.assemble("steps_history", listOf(stepsHeader(1), stepSlot(0, 1, 7)))
        assertEquals(1, out.byKind["slot"]!!.size)
    }

    @Test
    fun treatsANoDataPacketAsACompleteEmptyAnswer() {
        val empty = codec.encodeResponse("steps_history", emptyMap(), "no_data")
        val asm = codec.assembler("steps_history")
        assertTrue(asm.feed(empty))
        assertTrue(asm.result().noData)
        assertTrue(failure { asm.feed(empty) }.contains("after the end"))
    }

    @Test
    fun rejectsPacketsOutOfOrder() {
        val asm = codec.assembler("steps_history")
        asm.feed(stepsHeader(3))
        asm.feed(stepSlot(0, 3, 1))
        assertTrue(failure { asm.feed(stepSlot(2, 3, 1)) }.contains("out of order"))
    }

    @Test
    fun rejectsAnAnswerThatDoesNotStartWithItsHeader() {
        val asm = codec.assembler("steps_history")
        assertTrue(failure { asm.feed(stepSlot(0, 2, 1)) }.contains("missing header"))
    }

    @Test
    fun reportsAnIncompleteAnswer() {
        val asm = codec.assembler("steps_history")
        asm.feed(stepsHeader(3))
        asm.feed(stepSlot(0, 3, 1))
        assertTrue(failure { asm.result() }.contains("incomplete"))
    }

    @Test
    fun rejectsAPacketOfAnotherCommand() {
        val asm = codec.assembler("steps_history")
        val other = codec.encodeResponse("battery", mapOf("level" to 50L, "charging" to false))
        assertTrue(failure { asm.feed(other) }.contains("expected steps_history"))
    }

    @Test
    fun refusesACommandWithoutAMultiPacketAnswer() {
        assertTrue(failure { codec.assembler("battery") }.contains("multi-packet"))
    }

    @Test
    fun heartRateHistoryTheCountIncludesTheHeader() {
        val header = codec.encodeResponse("heart_rate_history", mapOf("packet_count" to 3L, "interval" to 5L), "header")
        val first =
            codec.encodeResponse(
                "heart_rate_history",
                mapOf("packet_index" to 1L, "timestamp" to 1000L, "values" to (60L..68L).toList()),
                "first_values",
            )
        val next =
            codec.encodeResponse(
                "heart_rate_history",
                mapOf("packet_index" to 2L, "values" to (70L..82L).toList()),
                "values",
            )
        val out = codec.assemble("heart_rate_history", listOf(header, first, next))
        @Suppress("UNCHECKED_CAST")
        val values = out.merged["values"] as List<Long>
        assertEquals(22, values.size)
        assertEquals(70L, values[9])
    }

    @Test
    fun hrvHistoryIsNotCompleteBeforeThePacketTheSpecNamesAsTheEnd() {
        val header = codec.encodeResponse("hrv_history", mapOf("total_size" to 5L, "interval" to 30L), "header")
        assertFalse(codec.assembler("hrv_history").feed(header))
    }
}
