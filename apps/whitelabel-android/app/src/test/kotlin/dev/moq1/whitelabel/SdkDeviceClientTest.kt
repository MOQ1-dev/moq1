package dev.moq1.whitelabel

import dev.moq1.sdk.Codec
import dev.moq1.sdk.FixedFraming
import dev.moq1.sdk.Moq1Sdk
import dev.moq1.sdk.checksum
import dev.moq1.whitelabel.device.DayValue
import dev.moq1.whitelabel.device.DemoValues
import dev.moq1.whitelabel.device.DeviceClientFactory
import dev.moq1.whitelabel.device.FakeDeviceClient
import dev.moq1.whitelabel.device.Link
import dev.moq1.whitelabel.device.LinkException
import dev.moq1.whitelabel.device.ProtocolClientProvider
import dev.moq1.whitelabel.device.LinkSpec
import dev.moq1.whitelabel.device.Phase
import dev.moq1.whitelabel.device.Readings
import dev.moq1.whitelabel.device.SdkDeviceClient
import dev.moq1.whitelabel.device.Source
import dev.moq1.whitelabel.device.Target
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.time.LocalDateTime
import java.util.UUID

/** a device on the other end of an in-memory link: every answer is built by the SDK codec. */
private class ScriptedLink(private val codec: Codec, private val answer: ScriptedLink.(String, Map<String, Any?>) -> Unit) : Link {
    val requests = mutableListOf<Pair<String, Map<String, Any?>>>()
    var firmware: ByteArray = ByteArray(0)
    var closed = false
    private val incoming = MutableSharedFlow<Pair<UUID, ByteArray>>(extraBufferCapacity = 256)

    override suspend fun open() = Unit

    override suspend fun write(characteristic: UUID, bytes: ByteArray, withResponse: Boolean) {
        // what the client wrote is decoded with the same codec: a wrong request would not decode
        val d = codec.decodeFrom(characteristic.toString(), bytes)
        synchronized(requests) { requests += d.command to d.fields }
        answer(d.command, d.fields)
    }

    override suspend fun read(characteristic: UUID): ByteArray = firmware

    override fun notifications(): Flow<Pair<UUID, ByteArray>> = incoming.asSharedFlow()

    val reconnected = MutableSharedFlow<Unit>(extraBufferCapacity = 4)

    override val reconnects: Flow<Unit> get() = reconnected.asSharedFlow()

    override suspend fun close() {
        closed = true
    }

    /** the device sends a packet or message answering (or announcing) [command]; a long one arrives in 20-byte pieces. */
    fun send(command: String, packet: ByteArray) {
        val framing = codec.framingOf(command)
        val uuid = UUID.fromString(codec.notifyCharacteristic(framing).uuid)
        val pieces = if (framing.kind == "length-prefixed") packet.toList().chunked(20).map { it.toByteArray() } else listOf(packet)
        for (p in pieces) incoming.tryEmit(uuid to p)
    }

    fun respond(command: String, fields: Map<String, Any?> = emptyMap(), kind: String? = null) =
        send(command, codec.encodeResponse(command, fields, kind))

    fun count(command: String): Int = synchronized(requests) { requests.count { it.first == command } }
}

class SdkDeviceClientTest {
    private val device = "band-qc-01"
    private val codec = Moq1Sdk.codec(device)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val logs = mutableListOf<String>()

    @After
    fun tearDown() {
        scope.cancel()
    }

    private fun client(link: Link, answerMs: Long = 300) =
        SdkDeviceClient(
            device,
            link,
            scope,
            answerMs = answerMs,
            historyMs = answerMs,
            keepaliveMs = 60_000,
            clock = { 1234L },
            now = { LocalDateTime.of(2026, 12, 11, 10, 30, 45) },
            log = { logs += it },
        )

    private suspend fun SdkDeviceClient.awaitReadings(timeoutMs: Long = 2000, predicate: (Readings) -> Boolean): Readings =
        withTimeout(timeoutMs) { readings.first(predicate) }

    private fun nightOf(daysAgo: Long) =
        mapOf(
            "days_ago" to daysAgo,
            "day_bytes" to 12L, // 4 plus 2 per stage entry
            "sleep_start" to 1380L,
            "sleep_end" to 420L,
            "stages" to listOf(
                mapOf("stage" to "light", "minutes" to 200L),
                mapOf("stage" to "deep", "minutes" to 90L),
                mapOf("stage" to "rem", "minutes" to 70L),
                mapOf("stage" to "awake", "minutes" to 15L),
            ),
        )

    @Test
    fun connectingReadsTheFirmwareAndSaysWhereTheValuesComeFrom() = runBlocking {
        val link = ScriptedLink(codec) { _, _ -> }
        link.firmware = "V1.0.0".toByteArray()
        val c = client(link)
        c.connect(Target.Twin("ws://twin"))
        assertEquals(Phase.CONNECTED, c.state.value.phase)
        assertEquals(Source.TWIN, c.state.value.source)
        assertEquals("V1.0.0", c.readings.value.firmware)
        assertFalse(c.readings.value.simulated) // read from a device, never made up
    }

    @Test
    fun liveHeartRateFlowsIntoTheReadingsAndStopsWithTheStopAction() = runBlocking {
        val link = ScriptedLink(codec) { command, fields ->
            if (command == "realtime_start" && fields["action"] == "start") {
                respond("realtime_start", mapOf("data_type" to "heart_rate", "error_code" to "ok", "value" to 72L))
            }
        }
        val c = client(link)
        c.connect(Target.Real("AA:BB", "band"))
        c.startLiveHeartRate()
        val r = c.awaitReadings { it.heartRate == 72 }
        assertEquals(1234L, r.updatedAtMs)
        assertEquals(listOf("realtime_start" to "start"), link.requests.map { it.first to it.second["action"] })
        assertEquals("heart_rate", link.requests[0].second["data_type"])

        // the band says it is not worn: no heart rate, not a zero
        link.respond("realtime_start", mapOf("data_type" to "heart_rate", "error_code" to "not_worn", "value" to 0L))
        val notWorn = c.awaitReadings { it.heartRate == null }
        assertEquals(true, notWorn.notWorn) // the app can raise its "not worn" alert from this
        assertEquals(false, r.notWorn)
        link.respond("realtime_start", mapOf("data_type" to "heart_rate", "error_code" to "ok", "value" to 66L))
        assertEquals(false, c.awaitReadings { it.heartRate == 66 }.notWorn)

        // on exit the same command is sent with the stop action
        c.stopLiveHeartRate()
        assertEquals("stop", link.requests.last().second["action"])
        assertEquals("realtime_start", link.requests.last().first)
    }

    @Test
    fun theKeepAliveIsSentWhileTheMeasurementRuns() = runBlocking {
        val link = ScriptedLink(codec) { _, _ -> }
        val c = SdkDeviceClient(device, link, scope, keepaliveMs = 50)
        c.connect(Target.Twin(""))
        c.startLiveHeartRate()
        withTimeout(2000) { while (link.count("realtime_keepalive") < 2) kotlinx.coroutines.delay(20) }
        c.stopLiveHeartRate()
        val sent = link.count("realtime_keepalive")
        kotlinx.coroutines.delay(200)
        assertEquals(sent, link.count("realtime_keepalive")) // stopping stops the keep-alives
    }

    @Test
    fun aLinkThatComesBackStartsTheLiveHeartRateAgain() = runBlocking {
        val link = ScriptedLink(codec) { _, _ -> }
        val c = client(link)
        c.connect(Target.Real("AA:BB", "band"))
        c.startLiveHeartRate()
        assertEquals(1, link.requests.count { it.first == "realtime_start" && it.second["action"] == "start" })
        link.reconnected.tryEmit(Unit)
        withTimeout(2000) { while (logs.none { it.contains("started again") }) kotlinx.coroutines.delay(20) }
        assertEquals(2, link.requests.count { it.first == "realtime_start" && it.second["action"] == "start" })
    }

    @Test
    fun aLinkThatComesBackLeavesAStoppedMeasurementAlone() = runBlocking {
        val link = ScriptedLink(codec) { _, _ -> }
        val c = client(link)
        c.connect(Target.Real("AA:BB", "band"))
        link.reconnected.tryEmit(Unit) // live heart rate was never on
        kotlinx.coroutines.delay(200) // let that reconnect be handled before the start (else it races the start)
        c.startLiveHeartRate()
        c.stopLiveHeartRate()
        val before = link.count("realtime_start")
        link.reconnected.tryEmit(Unit) // and it was stopped on purpose
        kotlinx.coroutines.delay(200)
        assertEquals(before, link.count("realtime_start"))
    }

    /** an answer to [command] with the spec's error flag set on its command byte, checksum redone (no bytes written here). */
    private fun errorAnswerTo(command: String): ByteArray {
        val fr = codec.framingOf(command) as FixedFraming
        val bytes = if (codec.command(command).response?.none == true) codec.encodeRequest(command) else codec.encodeResponse(command)
        bytes[fr.commandOffset] = (bytes[fr.commandOffset].toInt() or fr.errorFlagMask).toByte()
        val sum = checksum(bytes, fr.checksumAlgorithm, fr.checksumCovers.first, fr.checksumCovers.second)!!
        bytes[fr.checksumOffset!!] = sum.toByte()
        return bytes
    }

    private fun startsOf(link: ScriptedLink) = link.requests.count { it.first == "realtime_start" && it.second["action"] == "start" }

    @Test
    fun anErrorAnswerToTheFirstStartSendsTheStartOnceMoreAndNeverTwice() = runBlocking {
        val link = ScriptedLink(codec) { _, _ -> }
        val c = SdkDeviceClient(device, link, scope, keepaliveMs = 60_000, clock = { 1234L }, log = { logs += it }, startRetryMs = 100)
        c.connect(Target.Real("AA:BB", "band"))
        c.startLiveHeartRate()
        assertEquals(1, startsOf(link))
        link.send("realtime_start", errorAnswerTo("realtime_start")) // must not throw or get decoded
        withTimeout(2000) { while (startsOf(link) < 2) kotlinx.coroutines.delay(20) }
        kotlinx.coroutines.delay(300)
        assertEquals(2, startsOf(link))
        // a second error answer is left alone
        link.send("realtime_start", errorAnswerTo("realtime_start"))
        link.send("realtime_keepalive", errorAnswerTo("realtime_keepalive"))
        kotlinx.coroutines.delay(400)
        assertEquals(2, startsOf(link))
        c.stopLiveHeartRate()
    }

    @Test
    fun anErrorAnswerToAnotherCommandOrAfterTheFirstSecondsDoesNotRepeatTheStart() = runBlocking {
        val link = ScriptedLink(codec) { _, _ -> }
        var now = 1234L
        val c = SdkDeviceClient(device, link, scope, keepaliveMs = 60_000, clock = { now }, startRetryMs = 50, startRetryWindowMs = 5_000)
        c.connect(Target.Real("AA:BB", "band"))
        c.startLiveHeartRate()
        link.send("battery", errorAnswerTo("battery"))
        kotlinx.coroutines.delay(300)
        assertEquals(1, startsOf(link))
        now += 6_000 // well past the first seconds
        link.send("realtime_start", errorAnswerTo("realtime_start"))
        kotlinx.coroutines.delay(300)
        assertEquals(1, startsOf(link))
        c.stopLiveHeartRate()
    }

    @Test
    fun aNormalStartIsNotRepeated() = runBlocking {
        val link = ScriptedLink(codec) { command, fields ->
            if (command == "realtime_start" && fields["action"] == "start") {
                respond("realtime_start", mapOf("data_type" to "heart_rate", "error_code" to "ok", "value" to 0L))
            }
        }
        val c = SdkDeviceClient(device, link, scope, keepaliveMs = 60_000, clock = { 1234L }, startRetryMs = 50)
        c.connect(Target.Real("AA:BB", "band"))
        c.startLiveHeartRate()
        kotlinx.coroutines.delay(400)
        assertEquals(1, startsOf(link))
        assertNull(c.readings.value.heartRate) // the warm-up zeros are no reading
        c.stopLiveHeartRate()
    }

    @Test
    fun anErrorAnswerThatArrivesDuringTheStartSendIsNotIgnored() = runBlocking {
        // the device answers the first start with the error flag before the write call returns
        val link = ScriptedLink(codec) { command, fields ->
            if (command == "realtime_start" && fields["action"] == "start" && startsOf(this) == 1) {
                send("realtime_start", errorAnswerTo("realtime_start"))
            }
        }
        val c = SdkDeviceClient(device, link, scope, keepaliveMs = 60_000, clock = { 1234L }, startRetryMs = 50)
        c.connect(Target.Real("AA:BB", "band"))
        c.startLiveHeartRate()
        withTimeout(2000) { while (startsOf(link) < 2) kotlinx.coroutines.delay(20) }
        c.stopLiveHeartRate()
    }

    @Test
    fun aStartThatCouldNotBeSentLeavesTheLiveHeartRateOff() = runBlocking {
        val link = ScriptedLink(codec) { command, fields ->
            if (command == "realtime_start" && fields["action"] == "start") throw LinkException("write failed")
        }
        val c = SdkDeviceClient(device, link, scope, keepaliveMs = 60_000, clock = { 1234L }, startRetryMs = 50)
        c.connect(Target.Real("AA:BB", "band"))
        try {
            c.startLiveHeartRate()
            fail("the failed send must reach the caller")
        } catch (e: LinkException) {
            // expected
        }
        link.reconnected.tryEmit(Unit) // never on, so a returning link starts nothing
        kotlinx.coroutines.delay(200)
        assertEquals(1, startsOf(link))
    }

    @Test
    fun theBatteryAnswerAndTheDeviceReportBothUpdateTheReadings() = runBlocking {
        val link = ScriptedLink(codec) { command, _ ->
            if (command == "battery") respond("battery", mapOf("level" to 64L, "charging" to false))
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        c.readBattery()
        assertEquals(64, c.readings.value.battery)
        assertEquals(false, c.readings.value.charging)
        link.respond("device_report", mapOf("level" to 80L, "charging" to true), kind = "battery")
        val r = c.awaitReadings { it.battery == 80 }
        assertEquals(true, r.charging)
        link.respond("device_report", mapOf("steps" to 1500L, "distance" to 900L), kind = "live_activity")
        val live = c.awaitReadings { it.steps == 1500 }
        assertEquals(900, live.distanceM)
    }

    @Test
    fun syncTimeSendsThePhonesLocalTime() = runBlocking {
        val link = ScriptedLink(codec) { command, _ -> if (command == "set_time") respond("set_time") }
        val c = client(link)
        c.connect(Target.Twin(""))
        c.syncTime()
        val f = link.requests.single { it.first == "set_time" }.second
        assertEquals(listOf(26L, 12L, 11L, 10L, 30L, 45L), listOf("year", "month", "day", "hour", "minute", "second").map { f[it] })
    }

    @Test
    fun sleepHistoryArrivesInPiecesOnTheBigDataChannelAndIsReassembled() = runBlocking {
        val link = ScriptedLink(codec) { command, _ ->
            if (command == "sleep_history") {
                respond("sleep_history", mapOf("day_count" to 2L, "days" to listOf(nightOf(0), nightOf(1))))
            }
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        val night = c.sleepHistory(0)!!
        assertEquals(90, night.deepMin)
        assertEquals(200, night.lightMin)
        assertEquals(70, night.remMin)
        assertEquals(15, night.awakeMin)
        assertEquals(360, night.totalMin)
        assertFalse(night.simulated)
        assertEquals(1, c.sleepHistory(1)!!.dayOffset)
    }

    @Test
    fun aNightTheDeviceDoesNotHaveIsNull() = runBlocking {
        val link = ScriptedLink(codec) { command, _ ->
            if (command == "sleep_history") respond("sleep_history", mapOf("day_count" to 1L, "days" to listOf(nightOf(0))))
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        assertNull(c.sleepHistory(3))
    }

    @Test
    fun stepsHistoryAssemblesTheSlotPacketsAndSumsThemPerDay() = runBlocking {
        val link = ScriptedLink(codec) { command, fields ->
            if (command == "steps_history") {
                if (fields["day_offset"] == 0L) {
                    respond("steps_history", mapOf("packet_count" to 2L), kind = "header")
                    for (i in 0L..1L) {
                        respond(
                            "steps_history",
                            mapOf("year" to 26L, "month" to 12L, "day" to 11L, "slot" to 40L + i, "packet_index" to i, "packet_count" to 2L, "steps" to 100L + 150L * i, "distance" to 70L),
                            kind = "slot",
                        )
                    }
                } else {
                    respond("steps_history", kind = "no_data")
                }
            }
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        assertEquals(listOf(DayValue(0, 350)), c.stepsHistory(3)) // days 1 and 2 have nothing
        assertEquals(listOf(0L, 1L, 2L), link.requests.filter { it.first == "steps_history" }.map { it.second["day_offset"] })
    }

    @Test
    fun heartRateHistoryAveragesTheSamplesOfEachDay() = runBlocking {
        val link = ScriptedLink(codec) { command, fields ->
            if (command == "heart_rate_history") {
                respond("heart_rate_history", mapOf("packet_count" to 3L, "interval" to 5L), kind = "header")
                respond("heart_rate_history", mapOf("packet_index" to 1L, "timestamp" to 1L, "values" to List(9) { if (it < 2) 60L + 10 * it else 0L }), kind = "first_values")
                respond("heart_rate_history", mapOf("packet_index" to 2L, "values" to List(13) { if (it == 0) 80L else 0L }), kind = "values")
            }
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        assertEquals(listOf(DayValue(0, 70)), c.heartRateHistory(1)) // (60 + 70 + 80) / 3, empty samples left out
        // the request names the day by the spec's rule: local midnight written as if it were UTC
        val day = link.requests.single { it.first == "heart_rate_history" }.second["day_start"] as Long
        assertEquals(java.time.LocalDate.of(2026, 12, 11).atStartOfDay().toEpochSecond(java.time.ZoneOffset.UTC), day)
    }

    private fun hrvAnswer(link: ScriptedLink) {
        link.respond("hrv_history", mapOf("total_size" to 3L, "interval" to 30L), kind = "header")
        link.respond("hrv_history", mapOf("packet_index" to 1L, "days_ago" to 0L, "values" to List(12) { 40L + it }), kind = "first_values")
        link.respond("hrv_history", mapOf("packet_index" to 2L, "values" to List(13) { if (it < 3) 60L else 0L }), kind = "values")
    }

    @Test
    fun hrvSamplesAssembleTheLogInOrderAndKeepTheHeadersInterval() = runBlocking {
        val link = ScriptedLink(codec) { command, _ -> if (command == "hrv_history") hrvAnswer(this) }
        val c = client(link)
        c.connect(Target.Twin(""))
        val day = c.hrvSamples(0)!!
        assertEquals(30, day.intervalMin)
        assertEquals(25, day.values.size)
        assertEquals(40, day.values.first())
        assertEquals(60, day.values[12])
        assertEquals(0, day.values.last()) // 0 stays in: the scores treat it as no reading
        assertEquals(0L, link.requests.single { it.first == "hrv_history" }.second["day_offset"])
    }

    @Test
    fun aLogWithNothingInItIsNull() = runBlocking {
        val link = ScriptedLink(codec) { command, _ ->
            if (command == "hrv_history") respond("hrv_history", kind = "no_data")
            if (command == "heart_rate_history") respond("heart_rate_history", kind = "no_data")
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        assertNull(c.hrvSamples(0))
        assertNull(c.heartRateSamples(1))
    }

    @Test
    fun heartRateSamplesKeepTheWholeLogAndItsInterval() = runBlocking {
        val link = ScriptedLink(codec) { command, _ ->
            if (command == "heart_rate_history") {
                respond("heart_rate_history", mapOf("packet_count" to 3L, "interval" to 5L), kind = "header")
                respond("heart_rate_history", mapOf("packet_index" to 1L, "timestamp" to 1L, "values" to List(9) { 50L + it }), kind = "first_values")
                respond("heart_rate_history", mapOf("packet_index" to 2L, "values" to List(13) { 0L }), kind = "values")
            }
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        val day = c.heartRateSamples(0)!!
        assertEquals(5, day.intervalMin)
        assertEquals(22, day.values.size)
        assertEquals(50, day.values.first())
    }

    @Test
    fun activityHistoryKeepsStepsDistanceCaloriesAndTheSlots() = runBlocking {
        val link = ScriptedLink(codec) { command, fields ->
            if (command == "steps_history") {
                if (fields["day_offset"] == 0L) {
                    respond("steps_history", mapOf("packet_count" to 2L), kind = "header")
                    for (i in 0L..1L) {
                        respond(
                            "steps_history",
                            mapOf(
                                "year" to 26L, "month" to 12L, "day" to 11L, "slot" to 40L + i, "packet_index" to i, "packet_count" to 2L,
                                "calories" to 10L + i, "steps" to 1200L * (i + 1), "distance" to 800L,
                            ),
                            kind = "slot",
                        )
                    }
                } else {
                    respond("steps_history", kind = "no_data")
                }
            }
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        val days = c.activityHistory(2)
        assertEquals(1, days.size)
        val d = days.single()
        assertEquals(0, d.dayOffset)
        assertEquals(3600, d.steps)
        assertEquals(1600, d.distanceM)
        assertEquals(21, d.calories)
        assertEquals(listOf(1200, 2400), d.slotSteps)
    }

    @Test
    fun aHistoryThatFailsBeforeAnythingCameIsAnErrorNotAnEmptyList() = runBlocking {
        val link = ScriptedLink(codec) { _, _ -> } // never answers
        val c = client(link, answerMs = 100)
        c.connect(Target.Twin(""))
        try {
            c.activityHistory(3)
            fail("a read that never answered must fail")
        } catch (e: LinkException) {
            assertTrue(e.message!!.contains("steps_history"))
        }
    }

    @Test
    fun sleepNightsComeFromOneRequest() = runBlocking {
        val link = ScriptedLink(codec) { command, _ ->
            if (command == "sleep_history") respond("sleep_history", mapOf("day_count" to 3L, "days" to listOf(nightOf(0), nightOf(2), nightOf(9))))
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        val nights = c.sleepNights(7)
        assertEquals(listOf(0, 2), nights.map { it.dayOffset }) // day 9 is outside the week
        assertEquals(1, link.count("sleep_history"))
    }

    @Test
    fun spo2HistoryPoolsBothNumbersOfEachHourSoTheirOrderDoesNotMatter() = runBlocking {
        val link = ScriptedLink(codec) { command, _ ->
            if (command == "spo2_history") {
                val day0 = mapOf("days_ago" to 0L, "hours" to List(24) { h -> mapOf("min" to if (h == 3) 91L else 95L, "max" to if (h == 5) 99L else 97L) })
                val day1 = mapOf("days_ago" to 1L, "hours" to List(24) { mapOf("min" to 0L, "max" to 0L) })
                respond("spo2_history", mapOf("blocks" to listOf(day0, day1)))
            }
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        val days = c.spo2History(7)
        assertEquals(1, days.size) // a day of zeros is no reading
        assertEquals(91, days.single().low)
        assertEquals(99, days.single().high)
    }

    @Test
    fun temperatureHistoryDecodesTheSamplesByTheSpecsRule() = runBlocking {
        val ring = Moq1Sdk.codec("ring-qc-01")
        val link = ScriptedLink(ring) { command, fields ->
            if (command == "temperature_history") {
                val samples = if (fields["day_offset"] == 0L) byteArrayOf(14, 16, 129.toByte()) else byteArrayOf(130.toByte())
                respond("temperature_history", mapOf("day_index" to fields["day_offset"], "interval" to 30L, "samples" to samples))
            }
        }
        val c = SdkDeviceClient("ring-qc-01", link, scope, answerMs = 300, historyMs = 300, keepaliveMs = 60_000, clock = { 1L }, now = { LocalDateTime.of(2026, 12, 11, 10, 30, 45) })
        c.connect(Target.Twin(""))
        val days = c.temperatureHistory(2)
        assertEquals(1, days.size) // the second day holds only an empty run
        assertEquals(33.5, days.single().meanC, 1e-9)
        assertEquals(2, days.single().readings)
    }

    @Test
    fun aRequestThatIsNotAnsweredFailsAfterTheTimeoutAndTheNextOneStillWorks() = runBlocking {
        var silent = true
        val link = ScriptedLink(codec) { command, _ ->
            if (command == "battery" && !silent) respond("battery", mapOf("level" to 55L, "charging" to false))
        }
        val c = client(link, answerMs = 100)
        c.connect(Target.Twin(""))
        try {
            c.readBattery()
            fail("a missing answer must not look like a success")
        } catch (e: LinkException) {
            assertTrue(e.message!!.contains("battery"))
        }
        silent = false
        c.readBattery()
        assertEquals(55, c.readings.value.battery)
    }

    @Test
    fun aHistoryTimeoutKeepsTheDaysThatCame() = runBlocking {
        val link = ScriptedLink(codec) { command, fields ->
            if (command == "steps_history" && fields["day_offset"] == 0L) {
                respond("steps_history", mapOf("packet_count" to 1L), kind = "header")
                respond("steps_history", mapOf("year" to 26L, "month" to 12L, "day" to 11L, "slot" to 1L, "packet_index" to 0L, "packet_count" to 1L, "steps" to 500L), kind = "slot")
            } // day 1 is never answered
        }
        val c = client(link, answerMs = 150)
        c.connect(Target.Twin(""))
        assertEquals(listOf(DayValue(0, 500)), c.stepsHistory(3))
        assertEquals(2, link.requests.count { it.first == "steps_history" }) // it stopped at the first silence
        assertTrue(logs.any { it.contains("history stopped") })
    }

    @Test
    fun aPacketThatDoesNotDecodeIsIgnoredAndTheClientKeepsWorking() = runBlocking {
        val link = ScriptedLink(codec) { command, _ ->
            if (command == "battery") {
                send("battery", ByteArray(16) { 0x7 }) // wrong checksum and command: noise
                respond("battery", mapOf("level" to 30L, "charging" to false))
            }
        }
        val c = client(link)
        c.connect(Target.Twin(""))
        c.readBattery()
        assertEquals(30, c.readings.value.battery)
        assertTrue(logs.any { it.contains("does not decode") })
    }

    @Test
    fun theFactoryGivesTheProtocolClientToLinksAndSimulatedValuesToNoLink() {
        val factory = DeviceClientFactory(scope, device)
        assertTrue(factory.create(ScriptedLink(codec) { _, _ -> }) is SdkDeviceClient)
        val offline = factory.create(null)
        assertTrue(offline.readings.value.simulated)
        assertEquals(DemoValues.FIRMWARE, "simulated")
    }

    @Test
    fun theLinkSpecComesFromTheSdkNotFromLiterals() {
        val spec = LinkSpec(device)
        assertEquals(Moq1Sdk.scanFilter(Moq1Sdk.platformOf(device)).services.first(), spec.scanService.toString())
        val notify = codec.chars.values.filter { it.role == "notify" }.map { it.uuid }
        assertTrue(notify.size >= 2) // the main and the big-data channel
        assertEquals(notify, spec.notifyCharacteristics.map { it.toString() })
    }

    @Test
    fun theScanMatchesRealAdvertisementsAndTheTwinThroughTheSdk() {
        val spec = LinkSpec(device)
        val bandService = java.util.UUID.fromString("0000fe00-0000-1000-8000-00805f9b34fb")
        val ringService = java.util.UUID.fromString("0000fee7-0000-1000-8000-00805f9b34fb")
        assertEquals("band", spec.match(listOf(bandService), emptyMap())?.category)
        assertEquals("ring", spec.match(listOf(ringService), emptyMap())?.category)
        val data = mapOf(0x1234 to byteArrayOf(0xFE.toByte(), 0xE7.toByte(), 1, 2, 3, 4, 5, 6))
        assertNull(spec.match(emptyList(), data)?.category)
        assertEquals(listOf("manufacturerData"), spec.match(emptyList(), data)?.matchedBy)
        assertEquals(listOf("service"), spec.match(listOf(spec.scanService), emptyMap())?.matchedBy)
        assertNull(spec.match(emptyList(), mapOf(0x4321 to byteArrayOf(0xFE.toByte(), 0xE7.toByte()))))
        assertEquals(setOf(bandService, ringService), spec.categoryServices.toSet())
    }

    @Test
    fun aPickedRingUsesTheRingDeviceAndAnUnnamedCategoryKeepsTheAppsOwn() {
        val spec = LinkSpec(device)
        assertEquals(device, spec.deviceFor(null))
        assertEquals(device, spec.deviceFor("band"))
        assertEquals("ring-qc-01", spec.deviceFor("ring"))
        assertEquals(device, spec.deviceFor("no-such-category"))
        assertTrue(LinkSpec.notifyOf("ring-qc-01").isNotEmpty())
    }

    @Test
    fun theFactoryUsesTheProtocolClientOfAnotherDeviceWhenAsked() {
        val made = mutableListOf<String>()
        val factory =
            DeviceClientFactory(
                scope,
                device,
                protocol = ProtocolClientProvider { made += "own"; FakeDeviceClient(scope = scope) },
                protocolFor = { id -> ProtocolClientProvider { made += id; FakeDeviceClient(scope = scope) } },
            )
        val link = ScriptedLink(codec) { _, _ -> }
        factory.create(link)
        factory.create(link, device)
        factory.create(link, "ring-qc-01")
        assertEquals(listOf("own", "own", "ring-qc-01"), made)
    }
}
