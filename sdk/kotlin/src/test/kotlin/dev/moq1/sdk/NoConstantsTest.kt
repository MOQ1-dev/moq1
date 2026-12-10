// The runtime must hold no protocol constants: command ids, UUIDs and magic bytes all come from the
// spec. This test reads the hand-written runtime sources and fails on a UUID, or on a byte written
// as a two-digit hex string.
package dev.moq1.sdk

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class NoConstantsTest {
    private val sources =
        File("src/main/kotlin/dev/moq1/sdk").listFiles { f -> f.extension == "kt" }!!.sortedBy { it.name }

    private val uuid = Regex("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")
    private val shortUuid = Regex("\\b0000[0-9a-fA-F]{4}-")
    private val hexByteString = Regex("\"[0-9a-fA-F]{2}\"")

    @Test
    fun findsTheRuntimeFiles() {
        val names = sources.map { it.name }
        assertTrue(names.containsAll(listOf("Codec.kt", "Fields.kt", "Framing.kt", "Assembler.kt", "Types.kt")))
    }

    @Test
    fun hasNoUuidAndNoByteWrittenAsAHexString() {
        for (f in sources) {
            val text = f.readText()
            assertEquals(f.name, emptyList<String>(), uuid.findAll(text).map { it.value }.toList())
            assertEquals(f.name, emptyList<String>(), shortUuid.findAll(text).map { it.value }.toList())
            assertEquals(f.name, emptyList<String>(), hexByteString.findAll(text).map { it.value }.toList())
        }
    }

    @Test
    fun theScannerCatchesWhatItShould() {
        assertTrue(hexByteString.containsMatchIn("val b = \"7f\""))
        assertTrue(uuid.containsMatchIn("00000000-0000-4000-8000-000000000001"))
    }
}
