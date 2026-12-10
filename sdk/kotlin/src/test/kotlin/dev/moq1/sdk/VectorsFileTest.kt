package dev.moq1.sdk

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class VectorsFileTest {
    @Test
    fun hasVectorsForEveryDevice() {
        assertTrue(Vectors.all.size > 20)
        val devices = Vectors.all.map { it.str("device") }.toSet()
        assertEquals(Moq1Sdk.deviceIds.toSet(), devices)
    }

    @Test
    fun requestsAndResponsesAreBothCovered() {
        val requests = Vectors.all.count { it["request"] is JsonObject }
        val responses = Vectors.all.sumOf { (it["responses"] as JsonArray).size }
        assertTrue("requests: $requests", requests > 10)
        assertTrue("responses: $responses", responses > 10)
        println("golden vectors: ${Vectors.all.size} examples, $requests requests, $responses responses")
    }
}
