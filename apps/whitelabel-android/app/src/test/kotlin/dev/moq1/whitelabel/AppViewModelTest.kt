package dev.moq1.whitelabel

import dev.moq1.sdk.Moq1Sdk
import dev.moq1.whitelabel.config.DeviceCapabilities
import dev.moq1.whitelabel.config.ResolvedConfig
import dev.moq1.whitelabel.device.DeviceClientFactory
import dev.moq1.whitelabel.device.FakeDeviceClient
import dev.moq1.whitelabel.device.FoundDevice
import dev.moq1.whitelabel.device.Phase
import dev.moq1.whitelabel.device.ProtocolClientProvider
import dev.moq1.whitelabel.device.ScanOutcome
import dev.moq1.whitelabel.device.Source
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.isActive
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.setMain
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AppViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private val logs = mutableListOf<String>()
    private val found = FoundDevice("AA:BB:CC:DD:EE:FF", "band-qc-01")
    private lateinit var fake: FakeDeviceClient

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        fake = FakeDeviceClient(clock = { 0L })
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun config(template: String = "starter", extra: String = ""): ResolvedConfig =
        TestFiles.setup("""{"schema":"moq1.app.v1","template":"$template","device":"band-qc-01","platform":"android"$extra}""").config

    private fun caps(without: Set<String> = emptySet()): DeviceCapabilities =
        DeviceCapabilities(
            Moq1Sdk.capabilities("band-qc-01").mapValues { (id, c) -> (c.available && id !in without) to c.confidence },
        )

    private fun viewModel(
        links: FakeLinks,
        config: ResolvedConfig = config(),
        capabilities: DeviceCapabilities = caps(),
    ): AppViewModel {
        // a link that opens gets the fake client; no link at all gets the simulated fallback
        val clients = DeviceClientFactory(CoroutineScope(Job() + dispatcher), "band-qc-01", protocol = ProtocolClientProvider { fake })
        return AppViewModel(config, capabilities, links, clients, scanTimeoutMs = 10, log = { logs += it })
    }

    @Test
    fun withoutPermissionTheNoticeShowsAndTheTwinConnects() {
        val vm = viewModel(FakeLinks(permission = false))
        vm.start()
        dispatcher.scheduler.runCurrent()
        val ui = vm.ui.value
        assertTrue(ui.showNotice)
        assertEquals(Source.TWIN, ui.link.source)
        assertEquals(Phase.CONNECTED, ui.link.phase)
        assertEquals(Status.NONE, ui.status)
    }

    @Test
    fun withPermissionAFoundDeviceIsUsed() {
        val links = FakeLinks(permission = true, scan = ScanOutcome.Found(found))
        val vm = viewModel(links)
        vm.start()
        dispatcher.scheduler.runCurrent()
        assertFalse(vm.ui.value.showNotice)
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
        assertEquals(1, links.scans)
    }

    @Test
    fun noDeviceFoundFallsBackToTheTwinAndSaysWhy() {
        val vm = viewModel(FakeLinks(scan = ScanOutcome.NotFound))
        vm.start()
        dispatcher.scheduler.runCurrent()
        assertEquals(Source.TWIN, vm.ui.value.link.source)
        assertEquals(Status.NO_DEVICE, vm.ui.value.status)
    }

    @Test
    fun bluetoothOffAndDeniedPermissionFallBackToTheTwin() {
        val off = viewModel(FakeLinks(scan = ScanOutcome.BluetoothOff))
        off.start()
        dispatcher.scheduler.runCurrent()
        assertEquals(Status.BLUETOOTH_OFF, off.ui.value.status)
        assertEquals(Source.TWIN, off.ui.value.link.source)

        val denied = viewModel(FakeLinks(permission = false))
        denied.start()
        dispatcher.scheduler.runCurrent()
        denied.onPermissionResult(false)
        assertEquals(Status.PERMISSION_DENIED, denied.ui.value.status)
        assertEquals(Source.TWIN, denied.ui.value.link.source)
    }

    @Test
    fun aRealDeviceThatDoesNotOpenFallsBackToTheTwin() {
        val vm = viewModel(FakeLinks(scan = ScanOutcome.Found(found), realOpens = false))
        vm.start()
        dispatcher.scheduler.runCurrent()
        assertEquals(Source.TWIN, vm.ui.value.link.source)
        assertEquals(Status.NO_DEVICE, vm.ui.value.status)
    }

    @Test
    fun withNothingReachableTheOfflineDemoIsClearlySimulated() {
        val vm = viewModel(FakeLinks(permission = true, scan = ScanOutcome.NotFound, twinOpens = false))
        vm.start()
        dispatcher.scheduler.runCurrent()
        val ui = vm.ui.value
        assertEquals(Source.SIMULATED, ui.link.source)
        assertEquals(Status.TWIN_UNREACHABLE, ui.status)
        assertTrue(ui.readings.simulated)
        assertTrue(ui.isSimulated())
        assertNotNull(ui.readings.heartRate) // live heart rate runs on the simulated client
    }

    @Test
    fun backToTheTwinLeavesARealDevice() {
        val vm = viewModel(FakeLinks(scan = ScanOutcome.Found(found)))
        vm.start()
        dispatcher.scheduler.runCurrent()
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
        vm.backToTwin()
        dispatcher.scheduler.runCurrent()
        assertEquals(Source.TWIN, vm.ui.value.link.source)
    }

    @Test
    fun requestRealWithoutPermissionShowsTheNoticeFirst() {
        val links = FakeLinks(permission = false)
        val vm = viewModel(links)
        vm.start()
        dispatcher.scheduler.runCurrent()
        vm.dismissNotice()
        assertFalse(vm.ui.value.showNotice)
        vm.requestReal()
        assertTrue(vm.ui.value.showNotice)
        assertEquals(0, links.scans)
        // the system dialog is answered: the scan starts
        links.permission = true
        links.scan = ScanOutcome.Found(found)
        vm.onPermissionResult(true)
        dispatcher.scheduler.runCurrent()
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
    }

    @Test
    fun liveHeartRateUpdatesTheStateAndIsLogged() {
        val vm = viewModel(FakeLinks(permission = false))
        vm.start()
        dispatcher.scheduler.runCurrent()
        assertTrue(fake.liveHeartRate)
        fake.emitHeartRate(81, atMs = 1000)
        dispatcher.scheduler.runCurrent()
        assertEquals(81, vm.ui.value.readings.heartRate)
        fake.emitHeartRate(97, atMs = 2000)
        dispatcher.scheduler.runCurrent()
        assertEquals(97, vm.ui.value.readings.heartRate)
        assertTrue(logs.contains("heart_rate bpm=81"))
        assertTrue(logs.contains("heart_rate bpm=97"))
    }

    @Test
    fun workoutCountsTimeInZonesFromTheMaxHeartRate() {
        val vm = viewModel(FakeLinks(permission = false), config("gym"))
        vm.start()
        dispatcher.scheduler.runCurrent()
        vm.startWorkout()
        fake.emitHeartRate(150, atMs = 1000) // 190 bpm max: zone 3 starts at 133, zone 4 at 152
        dispatcher.scheduler.runCurrent()
        assertEquals(3, vm.ui.value.workout.zone)
        fake.emitHeartRate(151, atMs = 3000)
        dispatcher.scheduler.runCurrent()
        fake.emitHeartRate(170, atMs = 4000)
        dispatcher.scheduler.runCurrent()
        val w = vm.ui.value.workout
        assertEquals(4, w.zone)
        assertEquals(2000L, w.zoneMs[3]) // the second reading closed 2 s in zone 3
        assertEquals(1000L, w.zoneMs[4])
        dispatcher.scheduler.advanceTimeBy(3000)
        dispatcher.scheduler.runCurrent()
        assertEquals(3, vm.ui.value.workout.elapsedSec)
        vm.stopWorkout()
        assertFalse(vm.ui.value.workout.running)
    }

    @Test
    fun aGapBetweenReadingsIsNotTimeInAZone() {
        val vm = viewModel(FakeLinks(permission = false), config("gym"))
        vm.start()
        dispatcher.scheduler.runCurrent()
        vm.startWorkout()
        fake.emitHeartRate(140, atMs = 1000)
        dispatcher.scheduler.runCurrent()
        fake.emitHeartRate(141, atMs = 60_000)
        dispatcher.scheduler.runCurrent()
        assertEquals(0L, vm.ui.value.workout.zoneMs[3])
    }

    @Test
    fun featuresTheDeviceLacksAreHiddenWithTheMissingCapability() {
        val vm = viewModel(FakeLinks(permission = false), capabilities = caps(without = setOf("sleep_history", "live_heart_rate")))
        vm.start()
        dispatcher.scheduler.runCurrent()
        val gated = vm.ui.value.gated
        assertEquals(emptyList<String>(), gated.enabled)
        assertEquals(listOf("live", "sleep"), gated.hidden.map { it.feature })
        assertEquals(listOf("live_heart_rate"), gated.hidden[0].missing)
        assertEquals(listOf("sleep_history"), gated.hidden[1].missing)
        assertFalse(fake.liveHeartRate) // nothing asks the device for what it lacks
    }

    @Test
    fun sleepAndHistoryLoadForTheirFeatures() {
        val sleepy = config("sleep") // sleep and history features
        val vm = viewModel(FakeLinks(permission = false), sleepy)
        vm.start()
        dispatcher.scheduler.runCurrent()
        val ui = vm.ui.value
        assertEquals(listOf("sleep", "history"), ui.gated.enabled)
        assertNotNull(ui.sleep)
        assertEquals(7, ui.steps.size)
        assertEquals(7, ui.heartRates.size)
    }

    @Test
    fun aPermissionRefusedForGoodShowsTheWayToTheSettingsAndUsesTheGrantWhenBack() {
        val links = FakeLinks(permission = false)
        val vm = viewModel(links)
        vm.start()
        dispatcher.scheduler.runCurrent()
        vm.onPermissionResult(granted = false, permanentlyDenied = true)
        assertTrue(vm.ui.value.permissionBlocked)
        assertEquals(Status.PERMISSION_DENIED, vm.ui.value.status)
        // no notice that would lead to a dialog that never shows
        vm.dismissNotice()
        vm.requestReal()
        assertFalse(vm.ui.value.showNotice)
        // nothing changed in the settings: coming back does nothing
        vm.onReturned()
        dispatcher.scheduler.runCurrent()
        assertEquals(0, links.scans)
        // allowed in the settings: the scan starts
        links.permission = true
        links.scan = ScanOutcome.Found(found)
        vm.onReturned()
        dispatcher.scheduler.runCurrent()
        assertFalse(vm.ui.value.permissionBlocked)
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
    }

    @Test
    fun anOrdinaryDenialIsNotPermanent() {
        val vm = viewModel(FakeLinks(permission = false))
        vm.start()
        dispatcher.scheduler.runCurrent()
        vm.onPermissionResult(false)
        assertFalse(vm.ui.value.permissionBlocked)
    }

    @Test
    fun aLinkThatKeepsRecoveringIsNotGivenUpOn() {
        val links = FakeLinks(permission = false)
        val vm = viewModel(links)
        vm.start()
        dispatcher.scheduler.runCurrent()
        // more drops than the limit of lost links in a row: each one is followed by data, so each is retried
        repeat(5) {
            fake.fail("dropped")
            dispatcher.scheduler.runCurrent()
        }
        assertEquals(6, links.made.size)
        assertEquals(Phase.CONNECTED, vm.ui.value.link.phase)
    }

    @Test
    fun clearingTheViewModelDisconnectsTheClientClosesTheLinkAndEndsTheScope() {
        val links = FakeLinks(permission = false)
        val scope = CoroutineScope(Job())
        val clients = DeviceClientFactory(scope, "band-qc-01", protocol = ProtocolClientProvider { fake })
        val vm = AppViewModel(config(), caps(), links, clients, scanTimeoutMs = 10, log = { logs += it }, clientScope = scope)
        val store = ViewModelStore()
        val factory = object : ViewModelProvider.Factory {
            @Suppress("UNCHECKED_CAST")
            override fun <T : ViewModel> create(modelClass: Class<T>): T = vm as T
        }
        ViewModelProvider(store, factory)[AppViewModel::class.java]
        vm.start()
        dispatcher.scheduler.runCurrent()
        assertTrue(fake.liveHeartRate)
        assertFalse(fake.disconnected)
        store.clear()
        val until = System.currentTimeMillis() + 3000
        while (System.currentTimeMillis() < until && !(fake.disconnected && links.made.all { it.closed } && !scope.isActive)) Thread.sleep(10)
        assertTrue(fake.disconnected)
        assertFalse(fake.liveHeartRate) // the live measurement was stopped
        assertTrue(links.made.all { it.closed })
        assertFalse(scope.isActive)
    }

    @Test
    fun exportHoldsTheReadingsAndSaysWhenTheyAreSimulated() {
        val vm = viewModel(FakeLinks(permission = false, twinOpens = false, scan = ScanOutcome.NotFound))
        vm.start()
        dispatcher.scheduler.runCurrent()
        val json = JSONObject(vm.exportJson(nowMs = 5))
        assertEquals("band-qc-01", json.getString("device"))
        assertTrue(json.getBoolean("simulated"))
        assertTrue(json.getJSONObject("live").has("heartRateBpm"))
    }
}
