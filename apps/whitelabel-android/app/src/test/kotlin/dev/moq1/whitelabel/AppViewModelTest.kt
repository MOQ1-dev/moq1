package dev.moq1.whitelabel

import dev.moq1.sdk.Moq1Sdk
import dev.moq1.whitelabel.config.DeviceCapabilities
import dev.moq1.whitelabel.config.ResolvedConfig
import dev.moq1.whitelabel.device.DeviceClientFactory
import dev.moq1.whitelabel.device.FakeDeviceClient
import dev.moq1.whitelabel.device.FoundDevice
import dev.moq1.whitelabel.device.Held
import dev.moq1.whitelabel.device.HeldDevice
import dev.moq1.whitelabel.device.Phase
import dev.moq1.whitelabel.device.ProtocolClientProvider
import dev.moq1.whitelabel.device.ScanEvent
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
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AppViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private val logs = mutableListOf<String>()
    private lateinit var fake: FakeDeviceClient

    private companion object {
        const val WINDOW_MS = 10_000L
    }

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
        return AppViewModel(
            config, capabilities, links, clients,
            scanWindowMs = WINDOW_MS, now = { dispatcher.scheduler.currentTime }, log = { logs += it },
            ioDispatcher = dispatcher,
        )
    }

    // made-up advertised names: a made-up prefix and stand suffixes (the stand name map names them)
    private val first = FoundDevice("AA:BB:CC:DD:EE:01", "XX_AD96")
    private val second = FoundDevice("AA:BB:CC:DD:EE:02", "XX_B65A")

    private fun hear(links: FakeLinks, device: FoundDevice, rssi: Int) {
        links.events.tryEmit(ScanEvent.Seen(device, rssi))
        dispatcher.scheduler.runCurrent()
    }

    private fun pass(ms: Long) {
        dispatcher.scheduler.advanceTimeBy(ms)
        dispatcher.scheduler.runCurrent()
    }

    private fun startWithPicker(links: FakeLinks = FakeLinks()): Pair<AppViewModel, FakeLinks> {
        val vm = viewModel(links)
        vm.start()
        dispatcher.scheduler.runCurrent()
        return vm to links
    }

    @Test
    fun withoutPermissionTheNoticeShowsTheTwinConnectsAndNothingScans() {
        val links = FakeLinks(permission = false)
        val vm = viewModel(links)
        vm.start()
        dispatcher.scheduler.runCurrent()
        val ui = vm.ui.value
        assertTrue(ui.showNotice)
        assertEquals(Source.TWIN, ui.link.source)
        assertEquals(Phase.CONNECTED, ui.link.phase)
        assertEquals(Status.NONE, ui.status)
        assertNull(ui.picker)
        assertEquals(0, links.scans)
    }

    @Test
    fun withPermissionTheAppIsOnTheTwinWithThePickerOpenAndNoRealLink() {
        val (vm, links) = startWithPicker()
        assertFalse(vm.ui.value.showNotice)
        assertEquals(Source.TWIN, vm.ui.value.link.source)
        // the band config lists bands only by default
        assertEquals(PickerUi(emptyList(), searching = true, kind = "band", everyDevice = false), vm.ui.value.picker)
        assertEquals(listOf(false), links.scanModes)
        assertEquals(1, links.scans)
        assertTrue(links.realAddresses.isEmpty())
    }

    @Test
    fun exactlyOneDeviceIsShownAndStillNotConnected() {
        val (vm, links) = startWithPicker()
        hear(links, first, -60)
        assertEquals(listOf(first.address), vm.ui.value.picker!!.entries.map { it.address })
        pass(5_000)
        assertTrue(links.realAddresses.isEmpty())
        assertEquals(Source.TWIN, vm.ui.value.link.source)
    }

    @Test
    fun aPickDuringASlowTwinConnectKeepsThePickedDevice() {
        // the stand case: no twin answers yet when the visitor taps a device
        val links = FakeLinks().apply { twinGate = kotlinx.coroutines.CompletableDeferred() }
        val (vm, _) = startWithPicker(links)
        hear(links, first, -60)
        vm.pick(first.address)
        dispatcher.scheduler.runCurrent()
        pass(30_000)
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
        assertEquals(Status.NONE, vm.ui.value.status)
        assertTrue(links.made.first().closed) // the cancelled twin attempt let its link go
        assertFalse(links.made.last().closed)
    }

    /** picks a ring from a band config; the ring's capabilities are [ringCaps]. returns the ring's client and the view model. */
    private fun pickRing(ringCaps: DeviceCapabilities): Pair<FakeDeviceClient, AppViewModel> {
        val links = FakeLinks().apply { devicesByCategory["ring"] = "ring-qc-01" }
        val ringClient = FakeDeviceClient(clock = { 0L })
        val clients =
            DeviceClientFactory(
                CoroutineScope(Job() + dispatcher),
                "band-qc-01",
                protocol = ProtocolClientProvider { fake },
                protocolFor = { ProtocolClientProvider { ringClient } },
            )
        val vm = AppViewModel(
            config(), caps(), links, clients,
            scanWindowMs = WINDOW_MS, now = { dispatcher.scheduler.currentTime }, log = { logs += it },
            capabilitiesOf = { id -> if (id == "ring-qc-01") ringCaps else caps() },
        )
        vm.start()
        dispatcher.scheduler.runCurrent()
        val ring = FoundDevice("AA:BB:CC:DD:EE:07", "x", "ring")
        hear(links, ring, -50)
        vm.pick(ring.address)
        dispatcher.scheduler.runCurrent()
        return ringClient to vm
    }

    @Test
    fun aPickedDeviceLackingACapabilityIsNeverSentThatCommand() {
        val (ring, vm) = pickRing(caps(without = setOf("time_sync", "live_heart_rate")))
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
        assertFalse(ring.timeSynced)
        assertFalse(ring.liveHeartRate)
        // the ring's gating replaces the band config's
        assertTrue(vm.ui.value.gated.hidden.any { "live_heart_rate" in it.missing })
        assertTrue(fake.timeSynced) // the twin, a band, did get it
    }

    @Test
    fun aPickedDeviceWithTheCapabilityIsSentTheCommand() {
        val (ring, _) = pickRing(caps())
        assertTrue(ring.timeSynced)
    }

    @Test
    fun theCategoryReachesThePickerAndAPickedRingGetsTheRingClient() {
        val links = FakeLinks().apply { devicesByCategory["ring"] = "ring-qc-01" }
        val made = mutableListOf<String>()
        val scope = CoroutineScope(Job() + dispatcher)
        val clients =
            DeviceClientFactory(
                scope,
                "band-qc-01",
                protocol = ProtocolClientProvider { made += "band-qc-01"; fake },
                protocolFor = { id -> ProtocolClientProvider { made += id; fake } },
            )
        val vm = AppViewModel(config(), caps(), links, clients, scanWindowMs = WINDOW_MS, now = { dispatcher.scheduler.currentTime }, log = { logs += it })
        vm.start()
        dispatcher.scheduler.runCurrent()
        val ring = FoundDevice("AA:BB:CC:DD:EE:07", "x", "ring")
        hear(links, ring, -50)
        assertEquals(listOf("ring"), vm.ui.value.picker!!.entries.map { it.category })
        made.clear() // the twin's client came first
        vm.pick(ring.address)
        dispatcher.scheduler.runCurrent()
        assertEquals(listOf("ring-qc-01"), made)
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
    }

    @Test
    fun openingThePickerAgainClearsAStaleBluetoothOffLine() {
        val (vm, links) = startWithPicker()
        links.events.tryEmit(ScanEvent.BluetoothOff)
        dispatcher.scheduler.runCurrent()
        assertEquals(Status.BLUETOOTH_OFF, vm.ui.value.status)
        assertNull(vm.ui.value.picker)
        vm.requestReal()
        dispatcher.scheduler.runCurrent()
        assertEquals(Status.NONE, vm.ui.value.status)
        assertNotNull(vm.ui.value.picker)
    }

    @Test
    fun theScanStopsInTheBackgroundAndStartsAgainInFront() {
        val (vm, links) = startWithPicker()
        assertEquals(1, links.collecting)
        vm.onBackground()
        dispatcher.scheduler.runCurrent()
        assertEquals(0, links.collecting)
        assertNull(vm.ui.value.picker)
        vm.onForeground()
        dispatcher.scheduler.runCurrent()
        assertEquals(1, links.collecting)
        assertEquals(2, links.scans)
        assertNotNull(vm.ui.value.picker)
    }

    @Test
    fun comingToTheFrontWithoutAnOpenPickerDoesNotScan() {
        val (vm, links) = startWithPicker()
        vm.closePicker()
        dispatcher.scheduler.runCurrent()
        vm.onBackground()
        vm.onForeground()
        dispatcher.scheduler.runCurrent()
        assertEquals(1, links.scans)
        assertNull(vm.ui.value.picker)
    }

    @Test
    fun severalDevicesAreListedNearestFirst() {
        val (vm, links) = startWithPicker()
        hear(links, first, -80)
        hear(links, second, -50)
        pass(1_000)
        assertEquals(listOf("moq1 ring 1", "moq1 band 1"), vm.ui.value.picker!!.entries.map { it.name })
        assertTrue(links.realAddresses.isEmpty())
    }

    @Test
    fun theListRefreshesOnTheTickAndDropsSilentDevices() {
        val (vm, links) = startWithPicker()
        hear(links, first, -60)
        pass(3_000)
        hear(links, second, -70)
        assertEquals(1, vm.ui.value.picker!!.entries.size) // shown at the next tick
        pass(1_000)
        assertEquals(2, vm.ui.value.picker!!.entries.size)
        // only the second one keeps advertising: the first goes silent for the stale time
        repeat(6) {
            hear(links, second, -70)
            pass(1_000)
        }
        assertEquals(listOf(second.address), vm.ui.value.picker!!.entries.map { it.address })
    }

    @Test
    fun nothingHeardAfterTheWindowOffersTheTwin() {
        val (vm, links) = startWithPicker()
        pass(WINDOW_MS - 1_000)
        assertTrue(vm.ui.value.picker!!.searching)
        assertEquals(Status.NONE, vm.ui.value.status)
        pass(2_000)
        assertFalse(vm.ui.value.picker!!.searching)
        assertTrue(vm.ui.value.picker!!.entries.isEmpty())
        assertEquals(Status.NO_DEVICE, vm.ui.value.status)
        assertEquals(Source.TWIN, vm.ui.value.link.source)
        // a device that shows up later clears the message
        hear(links, first, -60)
        assertEquals(Status.NONE, vm.ui.value.status)
    }

    @Test
    fun pickingConnectsToThatDeviceAndClosesThePicker() {
        val (vm, links) = startWithPicker()
        hear(links, first, -50)
        hear(links, second, -70)
        pass(1_000)
        vm.pick(second.address)
        dispatcher.scheduler.runCurrent()
        assertEquals(listOf(second.address), links.realAddresses)
        assertNull(vm.ui.value.picker)
        assertEquals(0, links.collecting) // the scan stopped
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
        assertEquals(Status.NONE, vm.ui.value.status)
        // the friendly name everywhere (picker row, log, connected screen), never the advertised one
        assertTrue(logs.contains("picked name=moq1 ring 1 address=${second.address}"))
        assertTrue(logs.any { it.startsWith("connected source=REAL_DEVICE") && it.endsWith("name=moq1 ring 1") })
        assertEquals("moq1 ring 1", vm.ui.value.connectedName)
        assertTrue(logs.none { it.contains("XX_") })
    }

    @Test
    fun aPickedDeviceThatDoesNotOpenFallsBackToTheTwin() {
        val (vm, links) = startWithPicker(FakeLinks(realOpens = false))
        hear(links, first, -60)
        vm.pick(first.address)
        dispatcher.scheduler.runCurrent()
        assertEquals(Source.TWIN, vm.ui.value.link.source)
        assertEquals(Status.NO_DEVICE, vm.ui.value.status)
        assertNull(vm.ui.value.picker)
    }

    @Test
    fun pickingAnAddressThatIsNotListedDoesNothing() {
        val (vm, links) = startWithPicker()
        hear(links, first, -60)
        vm.pick("00:00:00:00:00:00")
        dispatcher.scheduler.runCurrent()
        assertTrue(links.realAddresses.isEmpty())
        assertNotNull(vm.ui.value.picker)
    }

    @Test
    fun switchingDeviceGoesBackToTheTwinAndOpensThePickerAgain() {
        val (vm, links) = startWithPicker()
        hear(links, first, -60)
        vm.pick(first.address)
        dispatcher.scheduler.runCurrent()
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
        vm.switchDevice()
        dispatcher.scheduler.runCurrent()
        assertEquals(Source.TWIN, vm.ui.value.link.source)
        assertNotNull(vm.ui.value.picker)
        assertEquals(2, links.scans)
        assertEquals(1, links.collecting)
        assertEquals(1, links.realAddresses.size) // switching did not connect to anything
    }

    @Test
    fun closingThePickerStopsTheScanAndStaysOnTheTwin() {
        val (vm, links) = startWithPicker()
        hear(links, first, -60)
        assertEquals(1, links.collecting)
        vm.closePicker()
        dispatcher.scheduler.runCurrent()
        assertNull(vm.ui.value.picker)
        assertEquals(0, links.collecting)
        assertEquals(Source.TWIN, vm.ui.value.link.source)
        assertTrue(links.realAddresses.isEmpty())
    }

    @Test
    fun bluetoothOffClosesThePickerAndSaysWhy() {
        val (vm, links) = startWithPicker()
        links.events.tryEmit(ScanEvent.BluetoothOff)
        dispatcher.scheduler.runCurrent()
        assertNull(vm.ui.value.picker)
        assertEquals(Status.BLUETOOTH_OFF, vm.ui.value.status)
        assertEquals(Source.TWIN, vm.ui.value.link.source)
        assertEquals(0, links.collecting)
    }

    @Test
    fun aScanThatFailsOrLosesThePermissionClosesThePicker() {
        val (failed, failedLinks) = startWithPicker()
        failedLinks.events.tryEmit(ScanEvent.Failed(2))
        dispatcher.scheduler.runCurrent()
        assertNull(failed.ui.value.picker)
        assertEquals(Status.NO_DEVICE, failed.ui.value.status)

        val (denied, deniedLinks) = startWithPicker()
        deniedLinks.events.tryEmit(ScanEvent.NoPermission)
        dispatcher.scheduler.runCurrent()
        assertNull(denied.ui.value.picker)
        assertEquals(Status.PERMISSION_DENIED, denied.ui.value.status)
    }

    @Test
    fun aDeniedPermissionStaysOnTheTwin() {
        val denied = viewModel(FakeLinks(permission = false))
        denied.start()
        dispatcher.scheduler.runCurrent()
        denied.onPermissionResult(false)
        assertEquals(Status.PERMISSION_DENIED, denied.ui.value.status)
        assertEquals(Source.TWIN, denied.ui.value.link.source)
    }

    @Test
    fun withNothingReachableTheOfflineDemoIsClearlySimulated() {
        val vm = viewModel(FakeLinks(permission = true, twinOpens = false))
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
        val (vm, links) = startWithPicker()
        hear(links, first, -60)
        vm.pick(first.address)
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
        // the system dialog is answered: the picker opens, still on the twin
        links.permission = true
        vm.onPermissionResult(true)
        dispatcher.scheduler.runCurrent()
        assertNotNull(vm.ui.value.picker)
        assertEquals(Source.TWIN, vm.ui.value.link.source)
        assertEquals(1, links.scans)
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
        // allowed in the settings: the picker opens
        links.permission = true
        vm.onReturned()
        dispatcher.scheduler.runCurrent()
        assertFalse(vm.ui.value.permissionBlocked)
        assertNotNull(vm.ui.value.picker)
        assertEquals(Source.TWIN, vm.ui.value.link.source)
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
        val vm = AppViewModel(config(), caps(), links, clients, scanWindowMs = WINDOW_MS, log = { logs += it }, clientScope = scope)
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
        val vm = viewModel(FakeLinks(permission = false, twinOpens = false))
        vm.start()
        dispatcher.scheduler.runCurrent()
        val json = JSONObject(vm.exportJson(nowMs = 5))
        assertEquals("band-qc-01", json.getString("device"))
        assertTrue(json.getBoolean("simulated"))
        assertTrue(json.getJSONObject("live").has("heartRateBpm"))
    }

    @Test
    fun theEscapeHatchRestartsTheScanForEveryDeviceAndBack() {
        val (vm, links) = startWithPicker()
        assertEquals(listOf(false), links.scanModes)
        vm.toggleEveryDevice()
        dispatcher.scheduler.runCurrent()
        assertEquals(listOf(false, true), links.scanModes)
        assertTrue(vm.ui.value.picker!!.everyDevice)
        assertEquals(1, links.collecting) // the first scan was stopped
        vm.toggleEveryDevice()
        dispatcher.scheduler.runCurrent()
        assertEquals(listOf(false, true, false), links.scanModes)
        assertFalse(vm.ui.value.picker!!.everyDevice)
    }

    @Test
    fun eachPickerOpeningStartsOnTheChosenKindAndTheToggleNeedsAnOpenPicker() {
        val (vm, links) = startWithPicker()
        vm.toggleEveryDevice()
        dispatcher.scheduler.runCurrent()
        assertTrue(vm.ui.value.picker!!.everyDevice)
        vm.closePicker()
        vm.toggleEveryDevice() // closed: does nothing
        dispatcher.scheduler.runCurrent()
        assertEquals(null, vm.ui.value.picker)
        assertEquals(listOf(false, true), links.scanModes)
        vm.openPicker()
        dispatcher.scheduler.runCurrent()
        assertFalse(vm.ui.value.picker!!.everyDevice)
        assertEquals(listOf(false, true, false), links.scanModes)
    }

    @Test
    fun aDeviceThePhoneHoldsIsListedMarkedAndConnectedOnTap() {
        val links = FakeLinks()
        links.held = listOf(HeldDevice("AA:BB:CC:DD:EE:09", "XX_AD96", Held.CONNECTED, "band"))
        val (vm, _) = startWithPicker(links)
        val entry = vm.ui.value.picker!!.entries.single()
        assertEquals("moq1 band 1", entry.name)
        assertEquals(Held.CONNECTED, entry.held)
        assertEquals(0, entry.bars)
        // listing is not connecting
        assertTrue(links.realAddresses.isEmpty())
        vm.pick(entry.address)
        dispatcher.scheduler.runCurrent()
        assertEquals(listOf("AA:BB:CC:DD:EE:09"), links.realAddresses)
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
        assertEquals("moq1 band 1", vm.ui.value.connectedName)
    }

    @Test
    fun aHeldDeviceThatIsAlsoHeardIsListedOnceAsHeard() {
        val links = FakeLinks()
        links.held = listOf(HeldDevice(first.address, first.name, Held.PAIRED, "band"))
        val (vm, _) = startWithPicker(links)
        hear(links, first, -55)
        val entries = vm.ui.value.picker!!.entries
        assertEquals(1, entries.size)
        assertNull(entries.single().held)
    }

    @Test
    fun aHeldDeviceKeepsTheListFromBeingEmptyAfterTheWindow() {
        val links = FakeLinks()
        links.held = listOf(HeldDevice(first.address, first.name, Held.PAIRED, null))
        val (vm, _) = startWithPicker(links)
        pass(WINDOW_MS + 1_000)
        assertEquals(1, vm.ui.value.picker!!.entries.size)
        assertEquals(Status.NONE, vm.ui.value.status)
    }

    @Test
    fun anEmptyListAfterTheWindowGetsTheKindsHint() {
        val (vm, _) = startWithPicker()
        pass(WINDOW_MS + 1_000)
        val picker = vm.ui.value.picker!!
        assertTrue(picker.entries.isEmpty() && !picker.searching)
        assertEquals(EmptyHint.BAND, emptyHint(picker.kind, picker.everyDevice))
    }
}
