package dev.moq1.whitelabel

import dev.moq1.sdk.Moq1Sdk
import dev.moq1.whitelabel.config.DeviceCapabilities
import dev.moq1.whitelabel.config.ResolvedConfig
import dev.moq1.whitelabel.device.ActivityDay
import dev.moq1.whitelabel.device.DeviceClient
import dev.moq1.whitelabel.device.DeviceClientFactory
import dev.moq1.whitelabel.device.FakeDeviceClient
import dev.moq1.whitelabel.device.FoundDevice
import dev.moq1.whitelabel.device.LinkException
import dev.moq1.whitelabel.device.ProtocolClientProvider
import dev.moq1.whitelabel.device.SamplesDay
import dev.moq1.whitelabel.device.ScanEvent
import dev.moq1.whitelabel.device.SleepSummary
import dev.moq1.whitelabel.device.Source
import dev.moq1.whitelabel.today.Alert
import dev.moq1.whitelabel.today.AlertKind
import dev.moq1.whitelabel.today.AppPrefs
import dev.moq1.whitelabel.today.CardId
import dev.moq1.whitelabel.today.CardOrder
import dev.moq1.whitelabel.today.GoalField
import dev.moq1.whitelabel.today.Goals
import dev.moq1.whitelabel.today.LoadStatus
import dev.moq1.whitelabel.today.MemoryStore
import dev.moq1.whitelabel.today.TodayLoader
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.Job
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
import java.time.LocalDate

/** a client that counts what the today screen asks it, and can be made to fail one read. */
private class CountingClient(private val inner: FakeDeviceClient) : DeviceClient by inner {
    var activityCalls = 0
    var sleepCalls = 0
    var heartCalls = 0
    var failSleep = false

    override suspend fun activityHistory(days: Int): List<ActivityDay> {
        activityCalls++
        return inner.activityHistory(days)
    }

    override suspend fun sleepNights(days: Int): List<SleepSummary> {
        sleepCalls++
        if (failSleep) throw LinkException("no answer")
        return inner.sleepNights(days)
    }

    override suspend fun heartRateSamples(dayOffset: Int): SamplesDay? {
        heartCalls++
        return inner.heartRateSamples(dayOffset)
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class TodayViewModelTest {
    private val dispatcher = StandardTestDispatcher()
    private lateinit var fake: FakeDeviceClient
    private lateinit var client: CountingClient
    private val notified = mutableListOf<Alert>()
    private val cleared = mutableListOf<AlertKind>()
    private val store = MemoryStore()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
        fake = FakeDeviceClient(clock = { 0L })
        client = CountingClient(fake)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun config(extra: String = ""): ResolvedConfig =
        TestFiles.setup("""{"schema":"moq1.app.v1","template":"starter","device":"band-qc-01","platform":"android"$extra}""").config

    private fun caps(): DeviceCapabilities =
        DeviceCapabilities(Moq1Sdk.capabilities("band-qc-01").mapValues { (_, c) -> c.available to c.confidence })

    private fun viewModel(
        links: FakeLinks = FakeLinks(permission = false),
        config: ResolvedConfig = config(),
        loader: TodayLoader = TodayLoader(),
    ): AppViewModel {
        val clients = DeviceClientFactory(CoroutineScope(Job() + dispatcher), "band-qc-01", protocol = ProtocolClientProvider { client })
        return AppViewModel(
            config, caps(), links, clients,
            now = { dispatcher.scheduler.currentTime },
            ioDispatcher = dispatcher,
            prefs = AppPrefs(store),
            loader = loader,
            today = { LocalDate.of(2026, 12, 12) },
            notify = { notified += it },
            clearNotification = { cleared += it },
        )
    }

    private fun run(vm: AppViewModel) {
        vm.start()
        dispatcher.scheduler.runCurrent()
    }

    private fun pass(ms: Long) {
        dispatcher.scheduler.advanceTimeBy(ms)
        dispatcher.scheduler.runCurrent()
    }

    private val ring = FoundDevice("AA:BB:CC:DD:EE:02", "XX_B65A")

    /** the app on a real device, picked from a scan. */
    private fun onRealDevice(beforePick: () -> Unit = {}): AppViewModel {
        val links = FakeLinks(permission = true)
        val vm = viewModel(links)
        run(vm)
        beforePick()
        links.events.tryEmit(ScanEvent.Seen(ring, -50))
        dispatcher.scheduler.runCurrent()
        vm.pick(ring.address)
        dispatcher.scheduler.runCurrent()
        return vm
    }

    // --- reading the week

    @Test
    fun onTheTwinTheWeekIsReadByItselfAndTheCardsAndScoresFillIn() {
        val vm = viewModel()
        run(vm)
        val t = vm.todayUi.value
        assertTrue(t.requested)
        assertFalse(t.reading)
        for (card in listOf(CardId.ACTIVITY, CardId.SLEEP, CardId.HEART, CardId.SPO2)) assertEquals(card.name, LoadStatus.DONE, t.load(card).status)
        // a band has no temperature: that card is never read
        assertEquals(LoadStatus.IDLE, t.load(CardId.TEMPERATURE).status)
        assertEquals(7, t.data.activity.size)
        assertEquals(7, t.data.heart.size)
        assertEquals(7, t.data.hrv.size)
        val scores = t.scores!!
        assertEquals("2026-12-12", scores.date)
        assertNotNull(scores.rest.value)
        // the older screens show the same reads
        assertNotNull(vm.ui.value.sleep)
        assertEquals(7, vm.ui.value.steps.size)
        assertEquals(7, vm.ui.value.heartRates.size)
    }

    @Test
    fun aRealDeviceIsReadOnlyWhenTheUserAsks() {
        // the twin was read by itself before the pick; from the pick on, nothing is asked
        val vm = onRealDevice(beforePick = {
            client.activityCalls = 0
            client.sleepCalls = 0
            client.heartCalls = 0
        })
        assertEquals(Source.REAL_DEVICE, vm.ui.value.link.source)
        assertFalse(vm.todayUi.value.requested)
        assertEquals(0, client.activityCalls)
        assertEquals(0, client.sleepCalls)
        assertEquals(0, client.heartCalls)
        assertNull(vm.todayUi.value.scores)
        // the button
        vm.readToday()
        dispatcher.scheduler.runCurrent()
        assertTrue(vm.todayUi.value.requested)
        assertEquals(1, client.activityCalls)
        assertEquals(1, client.sleepCalls)
        assertTrue(client.heartCalls >= 7)
        assertNotNull(vm.todayUi.value.scores)
    }

    @Test
    fun aCardThatCannotBeReadSaysSoAndTheOthersAreStillRead() {
        client.failSleep = true
        val vm = viewModel()
        run(vm)
        val t = vm.todayUi.value
        assertEquals(LoadStatus.FAILED, t.load(CardId.SLEEP).status)
        assertEquals(LoadStatus.DONE, t.load(CardId.ACTIVITY).status)
        assertEquals(LoadStatus.DONE, t.load(CardId.HEART).status)
        // rest is not possible without a night, and says why; effort still works from the heart-rate log
        val s = t.scores!!
        assertNull(s.rest.value)
        assertEquals("no_sleep", s.rest.notPossible)
        assertNotNull(s.effort.value)
    }

    @Test
    fun aReadThatNeverAnswersTimesOutOnItsCardAndTheNextCardIsRead() {
        val stuck = object : DeviceClient by fake {
            override suspend fun sleepNights(days: Int): List<SleepSummary> {
                kotlinx.coroutines.awaitCancellation()
            }
        }
        val clients = DeviceClientFactory(CoroutineScope(Job() + dispatcher), "band-qc-01", protocol = ProtocolClientProvider { stuck })
        val vm = AppViewModel(
            config(), caps(), FakeLinks(permission = false), clients,
            now = { dispatcher.scheduler.currentTime }, ioDispatcher = dispatcher, prefs = AppPrefs(MemoryStore()),
            loader = TodayLoader(cardTimeoutMs = 5_000),
        )
        run(vm)
        assertEquals(LoadStatus.LOADING, vm.todayUi.value.load(CardId.SLEEP).status)
        assertTrue(vm.todayUi.value.reading)
        pass(5_001)
        val t = vm.todayUi.value
        assertEquals(LoadStatus.FAILED, t.load(CardId.SLEEP).status)
        assertEquals(LoadStatus.DONE, t.load(CardId.HEART).status)
        assertFalse(t.reading)
    }

    // --- cards and goals on the phone

    @Test
    fun theConfigsModulesGiveTheDefaultOrderAndAMoveIsKept() {
        val vm = viewModel(config = config(""","modules":["hr","sleep","steps"]"""))
        run(vm)
        assertEquals(listOf(CardId.HEART, CardId.SLEEP, CardId.ACTIVITY), vm.prefsState.value.order.take(3))
        vm.moveCard(CardId.ACTIVITY, -1)
        assertEquals(listOf(CardId.HEART, CardId.ACTIVITY, CardId.SLEEP), vm.prefsState.value.order.take(3))
        // a new run reads the saved order
        val again = viewModel(config = config(""","modules":["hr","sleep","steps"]"""))
        assertEquals(listOf(CardId.HEART, CardId.ACTIVITY, CardId.SLEEP), again.prefsState.value.order.take(3))
        again.resetCardOrder()
        assertEquals(listOf(CardId.HEART, CardId.SLEEP, CardId.ACTIVITY), again.prefsState.value.order.take(3))
    }

    @Test
    fun aCardMovesPastOnesTheDeviceDoesNotShow() {
        val vm = viewModel()
        run(vm)
        val ui = vm.ui.value
        fun shown() = CardOrder.visible(vm.prefsState.value.order, ui.caps, "workouts" in ui.gated.enabled)
        val before = shown()
        assertFalse(CardId.TEMPERATURE in before) // a band has none
        vm.moveCard(before.last(), -1)
        val after = shown()
        assertEquals(before.size, after.size)
        assertEquals(before.last(), after[after.size - 2])
        // at the top, up does nothing
        val order = vm.prefsState.value.order
        vm.moveCard(after.first(), -1)
        assertEquals(order, vm.prefsState.value.order)
    }

    @Test
    fun goalsAreChangedWithinBoundsKeptAndResetToTheDefaultsAndTheSleepGoalFeedsRest() {
        val vm = viewModel()
        run(vm)
        val before = vm.todayUi.value.scores!!.rest.value!!
        repeat(3) { vm.stepGoal(GoalField.STEPS, 1) }
        assertEquals(9500, vm.prefsState.value.goals.steps)
        assertEquals(9500, AppPrefs(store).goals().steps)
        // the sleep goal is the need the rest score is measured against
        repeat(8) { vm.stepGoal(GoalField.SLEEP, 1) }
        assertTrue(vm.todayUi.value.scores!!.rest.value!! < before)
        vm.resetGoals()
        assertEquals(Goals.DEFAULT, vm.prefsState.value.goals)
        assertEquals(Goals.DEFAULT, AppPrefs(store).goals())
        assertEquals(before, vm.todayUi.value.scores!!.rest.value!!)
    }

    @Test
    fun theFirstRunCardIsShownOnceAndStaysDismissed() {
        val vm = viewModel()
        assertFalse(vm.prefsState.value.onboardingSeen)
        vm.markOnboardingSeen()
        assertTrue(vm.prefsState.value.onboardingSeen)
        assertTrue(viewModel().prefsState.value.onboardingSeen)
    }

    // --- alerts

    @Test
    fun aLowBatteryShowsAsAnAlertAndGoesWhenTheDeviceCharges() {
        val vm = viewModel()
        run(vm)
        assertTrue(vm.alerts.value.isEmpty())
        fake.update { it.copy(battery = 12, charging = false) }
        dispatcher.scheduler.runCurrent()
        assertEquals(listOf(Alert(AlertKind.LOW_BATTERY, 12)), vm.alerts.value)
        fake.update { it.copy(charging = true) }
        dispatcher.scheduler.runCurrent()
        assertTrue(vm.alerts.value.isEmpty())
    }

    @Test
    fun theLowBatteryThresholdIsTheUsersChoiceAndIsKept() {
        val vm = viewModel()
        run(vm)
        fake.update { it.copy(battery = 25, charging = false) }
        dispatcher.scheduler.runCurrent()
        assertTrue(vm.alerts.value.isEmpty())
        vm.stepLowBattery(1) // 25 %
        assertEquals(25, vm.prefsState.value.alerts.lowBatteryPct)
        assertEquals(listOf(AlertKind.LOW_BATTERY), vm.alerts.value.map { it.kind })
        assertEquals(25, AppPrefs(store).alerts().lowBatteryPct)
    }

    @Test
    fun noDataForTheChosenHoursRaisesAnAlert() {
        val vm = viewModel()
        run(vm)
        pass(11 * 3_600_000L)
        assertTrue(vm.alerts.value.none { it.kind == AlertKind.NO_DATA })
        pass(2 * 3_600_000L)
        assertEquals(listOf(AlertKind.NO_DATA), vm.alerts.value.map { it.kind })
        assertTrue(vm.alerts.value.single().value!! >= 12)
    }

    @Test
    fun aDeviceThatSaysItIsNotWornRaisesAnAlert() {
        val vm = viewModel()
        run(vm)
        fake.update { it.copy(notWorn = true) }
        dispatcher.scheduler.runCurrent()
        assertEquals(listOf(AlertKind.NOT_WORN), vm.alerts.value.map { it.kind })
        fake.update { it.copy(notWorn = false) }
        dispatcher.scheduler.runCurrent()
        assertTrue(vm.alerts.value.isEmpty())
    }

    @Test
    fun aLostLinkRaisesAnAlertEvenAfterTheAppFellBackToTheTwin() {
        val vm = onRealDevice()
        fake.fail("dropped")
        dispatcher.scheduler.runCurrent()
        // the app is on the twin again, but the device it lost is not back: the alert holds
        assertEquals(Source.TWIN, vm.ui.value.link.source)
        assertTrue(vm.alerts.value.any { it.kind == AlertKind.LINK_LOST })
        // the user's own choice to go back to the twin ends the news
        vm.backToTwin()
        dispatcher.scheduler.runCurrent()
        assertTrue(vm.alerts.value.none { it.kind == AlertKind.LINK_LOST })
    }

    @Test
    fun aLostTwinLinkThatComesBackClearsItsAlert() {
        val vm = viewModel()
        run(vm)
        fake.fail("dropped")
        dispatcher.scheduler.runCurrent()
        assertTrue(vm.alerts.value.none { it.kind == AlertKind.LINK_LOST })
    }

    // --- notifications

    @Test
    fun noNotificationIsMadeUntilTheUserSwitchesThemOn() {
        val vm = viewModel()
        run(vm)
        fake.update { it.copy(battery = 8, charging = false) }
        dispatcher.scheduler.runCurrent()
        assertEquals(1, vm.alerts.value.size)
        assertTrue(notified.isEmpty())
        // switching on tells about what holds now, once
        vm.setNotifications(on = true, granted = true)
        assertEquals(listOf(Alert(AlertKind.LOW_BATTERY, 8)), notified)
        assertTrue(vm.prefsState.value.alerts.notifications)
        assertTrue(AppPrefs(store).alerts().notifications)
        // the same alert does not notify again, a reading change or a tick does not repeat it
        fake.update { it.copy(battery = 7) }
        pass(61_000)
        assertEquals(1, notified.size)
    }

    @Test
    fun aNewAlertNotifiesAndAnEndedOneTakesItsNotificationBack() {
        val vm = viewModel()
        run(vm)
        vm.setNotifications(on = true, granted = true)
        fake.update { it.copy(notWorn = true) }
        dispatcher.scheduler.runCurrent()
        assertEquals(listOf(AlertKind.NOT_WORN), notified.map { it.kind })
        fake.update { it.copy(notWorn = false) }
        dispatcher.scheduler.runCurrent()
        assertEquals(listOf(AlertKind.NOT_WORN), cleared)
        // the same alert later is news again
        fake.update { it.copy(notWorn = true) }
        dispatcher.scheduler.runCurrent()
        assertEquals(2, notified.size)
    }

    @Test
    fun aDeniedPermissionPutsTheSwitchBackOffAndSaysWhy() {
        val vm = viewModel()
        run(vm)
        vm.setNotifications(on = true, granted = false)
        assertFalse(vm.prefsState.value.alerts.notifications)
        assertTrue(vm.prefsState.value.notificationsDenied)
        assertFalse(AppPrefs(store).alerts().notifications)
        // the next try clears the note
        vm.setNotifications(on = true, granted = true)
        assertFalse(vm.prefsState.value.notificationsDenied)
        assertTrue(vm.prefsState.value.alerts.notifications)
    }

    @Test
    fun switchingNotificationsOffTakesBackWhatIsShown() {
        val vm = viewModel()
        run(vm)
        fake.update { it.copy(battery = 8, charging = false) }
        vm.setNotifications(on = true, granted = true)
        dispatcher.scheduler.runCurrent()
        vm.setNotifications(on = false)
        assertEquals(listOf(AlertKind.LOW_BATTERY), cleared)
        // the alert still shows in the app
        assertEquals(1, vm.alerts.value.size)
    }
}
