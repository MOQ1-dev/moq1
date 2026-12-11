package dev.moq1.whitelabel

import dev.moq1.sdk.Codec
import dev.moq1.sdk.Measure
import dev.moq1.sdk.MeasureSettings
import dev.moq1.sdk.Moq1Sdk
import dev.moq1.whitelabel.config.DeviceCapabilities
import dev.moq1.whitelabel.config.ResolvedConfig
import dev.moq1.whitelabel.device.DeviceClient
import dev.moq1.whitelabel.device.DeviceClientFactory
import dev.moq1.whitelabel.device.FakeDeviceClient
import dev.moq1.whitelabel.device.FoundDevice
import dev.moq1.whitelabel.device.Link
import dev.moq1.whitelabel.device.LinkException
import dev.moq1.whitelabel.device.MeasureValue
import dev.moq1.whitelabel.device.ProtocolClientProvider
import dev.moq1.whitelabel.device.ScanEvent
import dev.moq1.whitelabel.device.SdkDeviceClient
import dev.moq1.whitelabel.device.Target
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import java.util.UUID

/** a device on the other end of an in-memory link that keeps one setting per settings command. */
private class SettingsLink(private val codec: Codec) : Link {
    val requests = mutableListOf<Pair<String, Map<String, Any?>>>()
    private val incoming = MutableSharedFlow<Pair<UUID, ByteArray>>(extraBufferCapacity = 64)
    private val state = HashMap<String, Map<String, Any?>>()
    var supportFlags: Map<String, Any?>? = null

    override suspend fun open() = Unit

    override suspend fun write(characteristic: UUID, bytes: ByteArray, withResponse: Boolean) {
        val d = codec.decodeFrom(characteristic.toString(), bytes)
        requests += d.command to d.fields
        if (d.command == "set_time") {
            supportFlags?.let { reply("set_time", it) }
            return
        }
        if (d.fields["action"] == "write") {
            state[d.command] = d.fields.filterKeys { it != "action" }
            reply(d.command, mapOf("action" to 2L))
        } else {
            reply(d.command, mapOf("action" to 1L) + (state[d.command] ?: emptyMap()))
        }
    }

    private fun reply(command: String, fields: Map<String, Any?>) {
        val framing = codec.framingOf(command)
        val uuid = UUID.fromString(codec.notifyCharacteristic(framing).uuid)
        incoming.tryEmit(uuid to codec.encodeResponse(command, fields))
    }

    override suspend fun read(characteristic: UUID): ByteArray = ByteArray(0)

    override fun notifications(): Flow<Pair<UUID, ByteArray>> = incoming.asSharedFlow()

    override suspend fun close() = Unit
}

class MeasuresTest {
    private val device = "band-qc-01"
    private val codec = Moq1Sdk.codec(device)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    @After
    fun tearDown() {
        scope.cancel()
    }

    private fun measure(key: String): Measure = Moq1Sdk.measuresFor(device).first { it.key == key }

    private fun client(link: Link) = SdkDeviceClient(device, link, scope, answerMs = 500, keepaliveMs = 60_000)

    // --- filtering

    @Test
    fun medicalAndSensitiveRowsAreHiddenUnlessTheConfigTurnsThemOn() {
        val all = Moq1Sdk.measuresFor(device)
        val hidden = all.filter { it.tags.medical || it.tags.sensitive }.map { it.key }
        assertTrue(hidden.isNotEmpty())
        val plain = visibleMeasures(all, null, medical = false).map { it.key }
        assertTrue(hidden.none { it in plain })
        val everything = visibleMeasures(all, null, medical = true).map { it.key }
        assertTrue(hidden.all { it in everything })
    }

    @Test
    fun aKnownUnsetSupportFlagHidesTheRowAndNoAnswerHidesNothing() {
        val all = Moq1Sdk.measuresFor(device)
        val stress = measure("stress")
        val flag = stress.supportFlag!!
        assertTrue(visibleMeasures(all, null, false).any { it.key == "stress" })
        assertTrue(visibleMeasures(all, setOf(flag), false).any { it.key == "stress" })
        assertFalse(visibleMeasures(all, emptySet(), false).any { it.key == "stress" })
    }

    @Test
    fun aMeasureWithoutASupportFlagIsAlwaysListed() {
        val noFlag = Moq1Sdk.measuresFor(device).filter { it.supportFlag == null && !it.tags.medical && !it.tags.sensitive }
        val shown = visibleMeasures(noFlag, emptySet(), false)
        assertEquals(noFlag.map { it.key }, shown.map { it.key })
    }

    @Test
    fun writesGoToTheTwinFreelyAndToARealDeviceOnlyAfterTheSwitch() {
        assertTrue(MeasuresUi(real = false).writesAllowed)
        assertFalse(MeasuresUi(real = true).writesAllowed)
        assertTrue(MeasuresUi(real = true, tryReal = true).writesAllowed)
    }

    // --- read and write against a fake link

    @Test
    fun aSettingIsReadAndWrittenThroughTheCodecAndReadBack() = runBlocking {
        val link = SettingsLink(codec)
        val c = client(link)
        c.connect(Target.Twin("ws://twin"))
        val settings = measure("stress").settings!!
        // nothing set yet on the fake device: it answers off (zero)
        link.requests.clear()
        c.writeMeasure(settings, true, null)
        val written = link.requests.single()
        assertEquals(settings.command, written.first)
        assertEquals("write", written.second["action"])
        assertEquals(settings.onValue, written.second[settings.enabledField])
        assertEquals(MeasureValue(true, null), c.readMeasure(settings))
        c.writeMeasure(settings, false, null)
        assertEquals(MeasureValue(false, null), c.readMeasure(settings))
    }

    @Test
    fun anIntervalIsWrittenOnlyWhenTheMeasureHasOne() = runBlocking {
        val link = SettingsLink(codec)
        val c = client(link)
        c.connect(Target.Twin("ws://twin"))
        val hr = measure("heart_rate").settings!!
        val field = hr.intervalField
        assertNotNull(field)
        val choice = hr.intervalChoices!!.first()
        link.requests.clear()
        c.writeMeasure(hr, true, choice)
        assertEquals(choice.toLong(), (link.requests.single().second[field!!] as Number).toLong())
        assertEquals(MeasureValue(true, choice), c.readMeasure(hr))
    }

    @Test
    fun theSetTimeAnswerIsRemembered() = runBlocking {
        val link = SettingsLink(codec)
        link.supportFlags = mapOf("supports_temperature" to true, "feature_flags_4" to listOf("supports_stress"))
        val c = client(link)
        c.connect(Target.Twin("ws://twin"))
        assertNull(c.support.value)
        c.syncTime()
        val set = c.support.value!!
        assertTrue("set_time.supports_temperature" in set)
        assertTrue("set_time.feature_flags_4.supports_stress" in set)
        assertFalse("set_time.feature_flags_4.supports_hrv" in set)
    }

    /** a real set_time reply through the client, then the real measures of a ring through the filter. */
    private fun shownAfterSetTime(reply: Map<String, Any?>): List<String> = runBlocking {
        val ring = "ring-qc-01"
        val ringCodec = Moq1Sdk.codec(ring)
        val link = SettingsLink(ringCodec)
        link.supportFlags = reply
        val c = SdkDeviceClient(ring, link, scope, answerMs = 500, keepaliveMs = 60_000)
        c.connect(Target.Twin("ws://twin"))
        c.syncTime()
        visibleMeasures(Moq1Sdk.measuresFor(ring), c.support.value, medical = false).map { it.key }
    }

    @Test
    fun stressShowsWhenTheSetTimeReplySetsItAndHidesWhenItIsClear() {
        val set = shownAfterSetTime(mapOf("feature_flags_4" to listOf("supports_stress", "supports_hrv")))
        assertTrue("stress" in set)
        assertTrue("hrv" in set)
        val clear = shownAfterSetTime(mapOf("feature_flags_4" to listOf("supports_hrv"), "supports_temperature" to true))
        assertFalse("stress" in clear)
        assertTrue("hrv" in clear)
        // nothing set at all: every flagged measure is hidden, the unflagged ones stay
        val none = shownAfterSetTime(emptyMap())
        assertFalse("stress" in none)
        assertTrue("steps" in none || "sleep" in none)
    }

    @Test
    fun logicReadsWritesAndReadsBackAndMarksAFailure() = runBlocking {
        val row = MeasureRow(measure("stress"))
        val fake = StubClient()
        val read = MeasuresLogic.read(fake, row)
        assertEquals(false, read.enabled)
        val wrote = MeasuresLogic.write(fake, read, true)
        assertEquals(true, wrote.enabled)
        assertEquals(1, fake.writes.size)
        assertFalse(wrote.failed)

        fake.failWrites = true
        val failed = MeasuresLogic.write(fake, wrote, false)
        assertTrue(failed.failed)
        assertEquals(true, failed.enabled) // unchanged: the write did not happen

        fake.failReads = true
        assertTrue(MeasuresLogic.read(fake, row).failed)
    }

    @Test
    fun aRowWithoutSettingsIsLeftAloneAndNothingIsSent() = runBlocking {
        val noSettings = Moq1Sdk.measuresFor(device).firstOrNull { it.settings == null }
        if (noSettings == null) return@runBlocking // every measure of this device has bytes
        val fake = StubClient()
        val row = MeasureRow(noSettings)
        assertEquals(row, MeasuresLogic.read(fake, row))
        assertEquals(row, MeasuresLogic.write(fake, row, true))
        assertTrue(fake.writes.isEmpty())
    }

    @Test
    fun theIntervalDefaultsToTheLastReadThenTheFirstChoice() = runBlocking {
        val hr = measure("heart_rate")
        val fake = StubClient()
        MeasuresLogic.write(fake, MeasureRow(hr, enabled = true, intervalMin = 30), true)
        assertEquals(30, fake.writes.last().third)
        MeasuresLogic.write(fake, MeasureRow(hr), true)
        assertEquals(hr.settings!!.intervalChoices!!.first(), fake.writes.last().third)
        MeasuresLogic.write(fake, MeasureRow(measure("stress")), true, intervalMin = 15)
        assertNull(fake.writes.last().third) // a measure without an interval field gets none
    }
}

/** a client that keeps each setting in memory. */
private class StubClient : DeviceClient by FakeDeviceClient(clock = { 0L }) {
    val values = HashMap<String, MeasureValue>()
    val writes = mutableListOf<Triple<String, Boolean, Int?>>()
    var failReads = false
    var failWrites = false

    override suspend fun readMeasure(settings: MeasureSettings): MeasureValue {
        if (failReads) throw LinkException("no answer")
        return values[settings.command] ?: MeasureValue(false, null)
    }

    override suspend fun writeMeasure(settings: MeasureSettings, on: Boolean, intervalMin: Int?) {
        if (failWrites) throw LinkException("no answer")
        writes += Triple(settings.command, on, intervalMin)
        values[settings.command] = MeasureValue(on, intervalMin)
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class MeasuresViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private val stub = StubViewClient()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun config(extra: String = ""): ResolvedConfig =
        TestFiles.setup("""{"schema":"moq1.app.v1","template":"starter","device":"band-qc-01","platform":"android"$extra}""").config

    private fun viewModel(links: FakeLinks, config: ResolvedConfig = config()): AppViewModel {
        val clients = DeviceClientFactory(CoroutineScope(Job() + dispatcher), "band-qc-01", protocol = ProtocolClientProvider { stub })
        val caps = DeviceCapabilities(Moq1Sdk.capabilities("band-qc-01").mapValues { (_, c) -> c.available to c.confidence })
        return AppViewModel(config, caps, links, clients, ioDispatcher = dispatcher)
    }

    private fun run(vm: AppViewModel) {
        dispatcher.scheduler.runCurrent()
    }

    @Test
    fun openingReadsEverySettingAndAWriteIsReadBackOnTheTwin() {
        val vm = viewModel(FakeLinks(permission = false))
        vm.start()
        run(vm)
        vm.openMeasures()
        run(vm)
        val rows = vm.measures.value.rows
        assertTrue(rows.isNotEmpty())
        assertTrue(rows.filter { it.measure.settings != null }.all { it.enabled == false && !it.busy })
        assertEquals(0, stub.writes.size) // opening only reads
        vm.setMeasure("stress", true)
        run(vm)
        assertEquals(1, stub.writes.size)
        assertEquals(true, vm.measures.value.rows.first { it.measure.key == "stress" }.enabled)
    }

    @Test
    fun aRealDeviceIsReadFromButNeverWrittenToWithoutTheSwitch() {
        val links = FakeLinks()
        val vm = viewModel(links)
        vm.start()
        run(vm)
        links.events.tryEmit(ScanEvent.Seen(FoundDevice("AA:BB:CC:DD:EE:01", "XX_AD96"), -50))
        run(vm)
        vm.pick("AA:BB:CC:DD:EE:01")
        run(vm)
        vm.openMeasures()
        run(vm)
        assertTrue(vm.measures.value.real)
        assertTrue(stub.reads > 0) // reads are allowed
        vm.setMeasure("stress", true)
        run(vm)
        assertTrue(stub.writes.isEmpty())
        vm.setTryReal(true)
        vm.setMeasure("stress", true)
        run(vm)
        assertEquals(1, stub.writes.size)
        // closing and opening again puts the switch back off
        vm.closeMeasures()
        vm.openMeasures()
        run(vm)
        assertFalse(vm.measures.value.tryReal)
    }

    @Test
    fun theMedicalFlagOfTheConfigShowsTheHiddenRows() {
        val off = viewModel(FakeLinks(permission = false))
        off.start()
        run(off)
        off.openMeasures()
        run(off)
        val hidden = Moq1Sdk.measuresFor("band-qc-01").filter { it.tags.medical || it.tags.sensitive }.map { it.key }
        assertTrue(off.measures.value.rows.none { it.measure.key in hidden })
        assertFalse(config().medicalMeasures)
        assertTrue(config(""","medicalMeasures":true""").medicalMeasures)
    }
}

/** the client of the view model tests: the twin-like fake with in-memory settings. */
private class StubViewClient : DeviceClient by FakeDeviceClient(clock = { 0L }) {
    val values = HashMap<String, MeasureValue>()
    val writes = mutableListOf<String>()
    var reads = 0

    override suspend fun readMeasure(settings: MeasureSettings): MeasureValue {
        reads++
        return values[settings.command] ?: MeasureValue(false, null)
    }

    override suspend fun writeMeasure(settings: MeasureSettings, on: Boolean, intervalMin: Int?) {
        writes += settings.command
        values[settings.command] = MeasureValue(on, intervalMin)
    }
}
