// Conformance: every example of every spec, decoded by the Python codec (the twin's), must decode to
// the same values here and encode to the same bytes. The vectors are the shared file
// sdk/vectors/examples.json, the same one the typescript tests read.
package dev.moq1.sdk

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.Parameterized

/** Warnings are compared by count and by the field each one names (the text may differ). */
private fun warningFields(warnings: List<String>): List<String> = warnings.map { it.substringBefore("=") }

private fun JsonArray.texts(): List<String> = map { (it as kotlinx.serialization.json.JsonPrimitive).content }

private fun assertSame(what: String, expected: kotlinx.serialization.json.JsonElement, actual: Any?) {
    val shown = plain(actual)
    assertTrue("$what: expected $expected, got $shown", jsonEquals(expected, shown))
}

@RunWith(Parameterized::class)
class ConformanceTest(private val label: String, private val v: JsonObject) {
    companion object {
        @JvmStatic
        @Parameterized.Parameters(name = "{0}")
        fun vectors(): List<Array<Any>> = Vectors.all.map { arrayOf(Vectors.label(it), it) }
    }

    private val device = v.str("device")!!
    private val command = v.str("command")!!
    private val framingName = v.str("framingName")
    private val spec = Moq1Sdk.deviceSpec(device)
    private val codec = Codec(spec)
    private val bytesNames = bytesFieldNames(spec, command)

    @Test
    fun requestDecodesAndEncodesLikePython() {
        val request = v["request"] as? JsonObject ?: return
        val d = codec.decode(hexToBytes(request.str("hex")!!), Direction.REQUEST, framingName)
        assertEquals(command, d.command)
        assertEquals("request", d.kind)
        assertSame("$label request fields", request["fields"]!!, d.fields)
        assertEquals(warningFields((request["warnings"] as JsonArray).texts()), warningFields(d.warnings))

        @Suppress("UNCHECKED_CAST")
        val fields = unplain(request["fields"]!!, bytesNames) as Map<String, Any?>
        val bytes = codec.encodeRequest(command, fields)
        assertEquals(request.str("encoded"), bytesToHex(bytes))
        if (v.str("framing") == "fixed") {
            // fixed packets: the spec example itself is what we write
            assertEquals(request.str("hex"), bytesToHex(bytes))
        }
    }

    @Test
    fun responsesDecodeAndEncodeLikePython() {
        val responses = v["responses"] as JsonArray
        responses.forEachIndexed { i, r ->
            val response = r as JsonObject
            val n = i + 1
            val bytes = hexToBytes(response.str("hex")!!)
            val d =
                if (v.str("transport") == "gatt-read") {
                    codec.decodeRead(command, bytes)
                } else {
                    codec.decode(bytes, Direction.RESPONSE, framingName)
                }
            assertEquals(command, d.command)
            assertEquals(response.str("kind") ?: "response", d.kind)
            assertSame("$label response $n fields", response["fields"]!!, d.fields)
            assertEquals(
                warningFields((response["warnings"] as JsonArray).texts()),
                warningFields(d.warnings),
            )
            val encoded = response["encoded"]
            if (encoded != null && encoded !is JsonNull) {
                val kind = response.str("kind")?.takeIf { it != "response" }

                @Suppress("UNCHECKED_CAST")
                val fields = unplain(response["fields"]!!, bytesNames) as Map<String, Any?>
                assertEquals(
                    "$label response $n encoded",
                    response.str("encoded"),
                    bytesToHex(codec.encodeResponse(command, fields, kind)),
                )
            }
        }
    }
}
