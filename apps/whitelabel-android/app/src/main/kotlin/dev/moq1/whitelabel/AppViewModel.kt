package dev.moq1.whitelabel

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dev.moq1.sdk.Moq1Sdk
import dev.moq1.whitelabel.config.DeviceCapabilities
import dev.moq1.whitelabel.config.FeatureNeeds
import dev.moq1.whitelabel.config.Gated
import dev.moq1.whitelabel.config.ResolvedConfig
import dev.moq1.whitelabel.device.DayValue
import dev.moq1.whitelabel.device.DeviceClient
import dev.moq1.whitelabel.device.DeviceClientFactory
import dev.moq1.whitelabel.device.Link
import dev.moq1.whitelabel.device.LinkFactory
import dev.moq1.whitelabel.device.LinkState
import dev.moq1.whitelabel.device.Phase
import dev.moq1.whitelabel.device.Readings
import dev.moq1.whitelabel.device.FoundDevice
import dev.moq1.whitelabel.device.ScanEvent
import dev.moq1.whitelabel.device.SleepSummary
import dev.moq1.whitelabel.device.Source
import dev.moq1.whitelabel.device.Target
import dev.moq1.whitelabel.device.TwinSocketLink
import dev.moq1.whitelabel.today.Alert
import dev.moq1.whitelabel.today.AlertKind
import dev.moq1.whitelabel.today.AlertLogic
import dev.moq1.whitelabel.today.AlertSettings
import dev.moq1.whitelabel.today.AlertState
import dev.moq1.whitelabel.today.AppPrefs
import dev.moq1.whitelabel.today.CardId
import dev.moq1.whitelabel.today.CardOrder
import dev.moq1.whitelabel.today.GoalField
import dev.moq1.whitelabel.today.GoalLogic
import dev.moq1.whitelabel.today.Goals
import dev.moq1.whitelabel.today.LoadStatus
import dev.moq1.whitelabel.today.MemoryStore
import dev.moq1.whitelabel.today.TodayData
import dev.moq1.whitelabel.today.TodayLoader
import dev.moq1.whitelabel.today.TodayLogic
import dev.moq1.whitelabel.today.TodayUi
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import java.time.LocalDate

/**
 * what the status line under the top bar says, besides the link itself; the screen maps it to a
 * string. the values after SCANNING say why the app is not on a real device.
 */
enum class Status {
    NONE,
    SCANNING,
    NO_DEVICE,
    BLUETOOTH_OFF,
    PERMISSION_DENIED,
    TWIN_UNREACHABLE,
}

/** the open device picker: what is in range, nearest first, and whether the scan is still in its opening window. */
data class PickerUi(
    val entries: List<PickerEntry> = emptyList(),
    val searching: Boolean = true,
    /** the device category the list is about ("band", "ring"), null when it is not known. */
    val kind: String? = null,
    /** true while the escape hatch is on: every device of the family is listed, not only [kind]. */
    val everyDevice: Boolean = false,
)

data class UiState(
    /** null = the picker is closed. */
    val picker: PickerUi? = null,
    val link: LinkState = LinkState(),
    /** the friendly name of the real device the app is on (from the stand name map), else null. */
    val connectedName: String? = null,
    val status: Status = Status.NONE,
    /** the notice that comes before the system's bluetooth permission dialog. */
    val showNotice: Boolean = false,
    /** the permission was refused with "don't ask again": only the app's system settings can grant it. */
    val permissionBlocked: Boolean = false,
    val readings: Readings = Readings(),
    val gated: Gated = Gated(emptyList(), emptyList()),
    val workout: WorkoutUi = WorkoutUi(),
    val sleep: SleepSummary? = null,
    val sleepLoaded: Boolean = false,
    val steps: List<DayValue> = emptyList(),
    val heartRates: List<DayValue> = emptyList(),
    /** the capabilities and id of the device the app talks to (a picked ring's, not the config's, when they differ). */
    val caps: DeviceCapabilities = DeviceCapabilities.NONE,
    val device: String = "",
)

/**
 * what the user chose and the app keeps on the phone, plus [notificationsDenied] (not kept): android
 * refused the notification permission, so the switch went back off and the settings screen says why.
 */
data class PrefsState(
    val order: List<CardId>,
    val goals: Goals,
    val alerts: AlertSettings,
    val onboardingSeen: Boolean,
    val notificationsDenied: Boolean = false,
)

/**
 * state and actions of the one screen. it always starts on the twin (else the offline demo with
 * simulated values). with the bluetooth permission it also opens the device picker; a real
 * device is connected only when the visitor picks one, never on its own.
 */
class AppViewModel(
    val config: ResolvedConfig,
    val capabilities: DeviceCapabilities,
    private val links: LinkFactory,
    private val clients: DeviceClientFactory,
    /** how long the picker says it is looking before it offers the twin when nothing was heard. */
    private val scanWindowMs: Long = 10_000,
    /** the clock the picker uses for staleness and its window; tests drive it. */
    private val now: () -> Long = System::currentTimeMillis,
    /** where progress lines go. the app passes [debugLog]; a release build logs nothing (heart rates are health data). */
    private val log: (String) -> Unit = {},
    /** the scope the clients of [clients] run in; it ends when this view model does. */
    private val clientScope: CoroutineScope? = null,
    /** the capabilities of another device of the platform (a ring picked by a band config); tests replace it. */
    private val capabilitiesOf: (String) -> DeviceCapabilities = DeviceCapabilities::fromSdk,
    /** the device category the picker lists by default (the config's device category); null lists everything. */
    private val kind: String? = kindOf(config.device),
    /** where the blocking binder calls of the picker run (held devices); tests pass their own. */
    private val ioDispatcher: CoroutineDispatcher = Dispatchers.IO,
    /** what the app keeps on the phone (card order, goals, alert settings, the first-run flag); tests pass a memory store. */
    private val prefs: AppPrefs = AppPrefs(MemoryStore()),
    /** reads the week for the today screen. */
    private val loader: TodayLoader = TodayLoader(log = log),
    /** the calendar day the scores are made for. */
    private val today: () -> LocalDate = { LocalDate.now() },
    /** shows an alert as a local notification (only called while the user has notifications on). */
    private val notify: (Alert) -> Unit = {},
    /** takes the notification of an alert that no longer holds back. */
    private val clearNotification: (AlertKind) -> Unit = {},
) : ViewModel() {
    private val _ui = MutableStateFlow(
        UiState(gated = FeatureNeeds.gate(config.features, capabilities), caps = capabilities, device = config.device),
    )
    val ui: StateFlow<UiState> = _ui.asStateFlow()

    // --- the today screen

    private val _today = MutableStateFlow(TodayUi())
    val todayUi: StateFlow<TodayUi> = _today.asStateFlow()

    private val _prefs = MutableStateFlow(
        PrefsState(
            order = prefs.cardOrder(CardOrder.fromModules(config.modules)),
            goals = prefs.goals(),
            alerts = prefs.alerts(),
            onboardingSeen = prefs.onboardingSeen,
        ),
    )
    val prefsState: StateFlow<PrefsState> = _prefs.asStateFlow()

    private val _alerts = MutableStateFlow<List<Alert>>(emptyList())

    /** the alerts that hold now, most urgent first. each shows on the today screen while it holds. */
    val alerts: StateFlow<List<Alert>> = _alerts.asStateFlow()

    private var todayJob: Job? = null
    private var alertJob: Job? = null
    private var lastDataAtMs: Long? = null
    private var linkLost = false
    private var lostSource: Source? = null
    private val notified = mutableSetOf<AlertKind>()

    /** the order of the cards when the user has not moved any: the config's modules decide it. */
    val defaultOrder: List<CardId> = CardOrder.fromModules(config.modules)

    fun moveCard(card: CardId, delta: Int) {
        val ui = _ui.value
        val visible = CardOrder.visible(_prefs.value.order, ui.caps, "workouts" in ui.gated.enabled)
        val next = CardOrder.moveAmongVisible(_prefs.value.order, visible, card, delta)
        if (next == _prefs.value.order) return
        prefs.saveCardOrder(next)
        _prefs.update { it.copy(order = next) }
    }

    /** back to the order the config's modules give. */
    fun resetCardOrder() {
        prefs.saveCardOrder(defaultOrder)
        _prefs.update { it.copy(order = defaultOrder) }
    }

    fun stepGoal(field: GoalField, direction: Int) {
        val next = GoalLogic.step(_prefs.value.goals, field, direction)
        prefs.saveGoals(next)
        _prefs.update { it.copy(goals = next) }
        recomputeScores()
    }

    /** "reset to the app's defaults". */
    fun resetGoals() {
        prefs.resetGoals()
        _prefs.update { it.copy(goals = Goals.DEFAULT) }
        recomputeScores()
    }

    fun stepLowBattery(direction: Int) = changeAlerts { it.copy(lowBatteryPct = AlertLogic.clampBattery(it.lowBatteryPct + 5 * direction)) }

    fun stepNoDataHours(direction: Int) = changeAlerts { it.copy(noDataHours = AlertLogic.clampHours(it.noDataHours + direction)) }

    private fun changeAlerts(change: (AlertSettings) -> AlertSettings) {
        val next = change(_prefs.value.alerts)
        prefs.saveAlerts(next)
        _prefs.update { it.copy(alerts = next) }
        refreshAlerts()
    }

    /**
     * the notifications switch. the screen asks android for the permission first and passes the answer:
     * [on] with [granted] false puts the switch back off and sets [PrefsState.notificationsDenied].
     */
    fun setNotifications(on: Boolean, granted: Boolean = true) {
        val effective = on && granted
        val next = _prefs.value.alerts.copy(notifications = effective)
        prefs.saveAlerts(next)
        _prefs.update { it.copy(alerts = next, notificationsDenied = on && !granted) }
        if (!effective) {
            notified.forEach(clearNotification)
            notified.clear()
        }
        refreshAlerts()
    }

    fun markOnboardingSeen() {
        prefs.onboardingSeen = true
        _prefs.update { it.copy(onboardingSeen = true) }
    }

    /** works out which alerts hold now; called when a reading, the link or a setting changes and once a minute. */
    private fun refreshAlerts() {
        val r = _ui.value.readings
        val state = AlertState(r.battery, r.charging, lastDataAtMs, r.notWorn == true, linkLost)
        val list = AlertLogic.evaluate(state, _prefs.value.alerts, now())
        _alerts.value = list
        // a notification comes once per alert, when it starts to hold, and goes when it stops
        val gone = notified.filter { kind -> list.none { it.kind == kind } }
        gone.forEach(clearNotification)
        notified.removeAll(gone.toSet())
        if (_prefs.value.alerts.notifications) {
            for (alert in AlertLogic.newlyRaised(notified, list)) {
                notify(alert)
                notified += alert.kind
            }
        }
    }

    private fun markData() {
        lastDataAtMs = now()
    }

    /**
     * reads the week for the today screen: on the twin it starts by itself, with a real device only
     * from the button (a real device is never read without the user asking).
     */
    fun readToday() {
        val c = client ?: return
        startToday(c)
    }

    private fun startToday(c: DeviceClient) {
        todayJob?.cancel()
        val caps = active
        _today.update { it.copy(requested = true, reading = true, loads = emptyMap()) }
        todayJob = viewModelScope.launch {
            try {
                val data = loader.read(c, caps) { card, load, partial ->
                    _today.update { it.copy(loads = it.loads + (card to load), data = partial) }
                    if (load.status == LoadStatus.DONE) markData()
                }
                applyToday(data)
            } finally {
                _today.update { it.copy(reading = false) }
                refreshAlerts()
            }
        }
    }

    private fun applyToday(data: TodayData) {
        _today.update { it.copy(data = data) }
        recomputeScores()
        // the older screens (sleep, history) show the same reads
        _ui.update {
            it.copy(
                sleep = data.nights.firstOrNull { n -> n.dayOffset == 0 } ?: it.sleep,
                sleepLoaded = it.sleepLoaded || data.nights.isNotEmpty(),
                steps = data.activity.map { a -> DayValue(a.dayOffset, a.steps) },
                heartRates = data.heart.mapNotNull { h ->
                    val v = h.values.filter { x -> x > 0 }
                    if (v.isEmpty()) null else DayValue(h.dayOffset, Math.round(v.average()).toInt())
                },
            )
        }
    }

    private fun recomputeScores() {
        val data = _today.value.data
        val scores = TodayLogic.scores(data, _prefs.value.goals, config.maxHr, today())
        _today.update { it.copy(scores = scores) }
    }

    private var connectJob: Job? = null
    private var pickerJob: Job? = null
    private var watchJobs = mutableListOf<Job>()
    private var workoutJob: Job? = null
    private var client: DeviceClient? = null
    private var link: Link? = null
    private var lastHeartAt = -1L
    private var lastSampleAt = 0L
    private var lostCount = 0
    private var started = false

    /** the capabilities of the device the client talks to: the app's own, or a picked ring's. */
    private var active: DeviceCapabilities = capabilities

    /** the id of the device the client talks to: the app's own, or a picked ring's. */
    private var activeDevice: String = config.device

    // --- the measurements screen

    private val _measures = MutableStateFlow(MeasuresUi())
    val measures: StateFlow<MeasuresUi> = _measures.asStateFlow()
    private var measuresOpen = false
    private var measuresJob: Job? = null

    /** the measurements screen opened: lists the device's measures and reads each setting (reads only; nothing is written). */
    fun openMeasures() {
        measuresOpen = true
        loadMeasures()
    }

    fun closeMeasures() {
        measuresOpen = false
        measuresJob?.cancel()
        measuresJob = null
        _measures.value = MeasuresUi()
    }

    private fun loadMeasures() {
        measuresJob?.cancel()
        val c = client ?: return
        val real = c.state.value.source == Source.REAL_DEVICE
        val all = runCatching { Moq1Sdk.measuresFor(activeDevice) }.getOrDefault(emptyList())
        val rows = MeasuresLogic.rows(all, c.support.value, config.medicalMeasures)
        // the "try on a real device" switch is off every time the screen loads
        _measures.value = MeasuresUi(rows.map { it.copy(busy = it.measure.settings != null) }, tryReal = false, real = real)
        measuresJob = viewModelScope.launch {
            for (row in rows) replaceRow(MeasuresLogic.read(c, row))
        }
    }

    private fun replaceRow(next: MeasureRow) {
        _measures.update { ui -> ui.copy(rows = ui.rows.map { if (it.measure.key == next.measure.key) next else it }) }
    }

    /** the "try on a real device (not checked yet)" switch: only then may a write reach a real device. */
    fun setTryReal(on: Boolean) {
        _measures.update { it.copy(tryReal = on) }
    }

    /** switches a measure on or off on the device, then reads it back. a real device only after [setTryReal]. */
    fun setMeasure(key: String, on: Boolean) = writeMeasure(key, on, null)

    /** chooses the interval (minutes) of a measure that has one; the measure stays on. */
    fun setMeasureInterval(key: String, minutes: Int) = writeMeasure(key, true, minutes)

    private fun writeMeasure(key: String, on: Boolean, interval: Int?) {
        val c = client ?: return
        val ui = _measures.value
        // checked against the live link too: a real device is never written to without the switch
        if (c.state.value.source == Source.REAL_DEVICE && !ui.tryReal) return
        if (!ui.writesAllowed) return
        val row = ui.rows.firstOrNull { it.measure.key == key } ?: return
        if (row.busy || row.measure.settings == null) return
        replaceRow(row.copy(busy = true, failed = false))
        viewModelScope.launch { replaceRow(MeasuresLogic.write(c, row, on, interval)) }
    }

    /** call once when the screen first shows: the twin first, then the picker (or the notice without the permission). */
    fun start() {
        if (started) return
        started = true
        // the alerts are looked at again every minute: "no data for some hours" needs the clock, not an event
        alertJob = viewModelScope.launch {
            while (true) {
                delay(ALERT_REFRESH_MS)
                refreshAlerts()
            }
        }
        connect(null)
        if (links.hasPermission()) {
            openPicker()
        } else {
            // the app is usable at once on the twin; the notice offers the real device
            _ui.update { it.copy(showNotice = true) }
        }
    }

    /** "connect real device": opens the picker; without the permission, the notice comes first. */
    fun requestReal() = openPicker()

    /**
     * scans while the picker is open and lists what it hears. nothing connects from here: only
     * [pick] does, so a visitor never lands on somebody else's device.
     */
    fun openPicker() {
        if (!links.hasPermission()) {
            // the system dialog would not show again: the settings line is the way out
            if (_ui.value.permissionBlocked) _ui.update { it.copy(status = Status.PERMISSION_DENIED) } else _ui.update { it.copy(showNotice = true) }
            return
        }
        pickerJob?.cancel()
        pickerPaused = false
        val list = PickerList()
        val openedAt = now()
        val every = everyDevice
        // devices the phone holds (connected or paired) do not advertise: listed beside the scan
        var held: List<PickerEntry> = emptyList()
        // a reason from an earlier try (bluetooth was off, the permission was missing) no longer holds
        _ui.update {
            it.copy(picker = PickerUi(kind = kind, everyDevice = every), status = if (it.status in PICKER_CLEARS) Status.NONE else it.status)
        }

        fun publish() {
            val t = now()
            val entries = mergePickerEntries(list.entries(t), held)
            val searching = t - openedAt < scanWindowMs
            _ui.update {
                if (it.picker == null) return@update it
                val status = when {
                    entries.isEmpty() && !searching -> Status.NO_DEVICE
                    entries.isNotEmpty() && it.status == Status.NO_DEVICE -> Status.NONE
                    else -> it.status
                }
                it.copy(picker = PickerUi(entries, searching, kind, every), status = status)
            }
        }

        pickerJob = viewModelScope.launch {
            launch {
                while (true) {
                    delay(REFRESH_MS)
                    publish()
                }
            }
            launch {
                while (true) {
                    // binder calls: off the main thread, the result is applied back here
                    val found = withContext(ioDispatcher) { links.heldDevices(every) }
                    held = heldEntries(found)
                    publish()
                    delay(HELD_REFRESH_MS)
                }
            }
            links.scan(every).collect { event ->
                when (event) {
                    is ScanEvent.Seen -> {
                        val first = list.entries(now()).isEmpty()
                        list.seen(event.device.address, event.device.name, event.rssi, now(), event.device.category)
                        if (first) publish()
                    }
                    ScanEvent.BluetoothOff -> stopPickerWith(Status.BLUETOOTH_OFF)
                    ScanEvent.NoPermission -> stopPickerWith(Status.PERMISSION_DENIED)
                    is ScanEvent.Failed -> {
                        log("scan failed: code ${event.code}")
                        stopPickerWith(Status.NO_DEVICE)
                    }
                }
            }
        }
    }

    /** the escape hatch: list every nearby device of the family, or go back to the app's kind only. restarts the scan. */
    fun toggleEveryDevice() {
        if (_ui.value.picker == null) return
        everyDevice = !everyDevice
        openPicker()
    }

    private var everyDevice = false

    private fun stopPickerWith(status: Status) {
        log("no scan: ${status.name.lowercase()}")
        stopPicker()
        _ui.update { it.copy(status = status) }
    }

    private fun stopPicker() {
        pickerJob?.cancel()
        pickerJob = null
        everyDevice = false // each opening starts on the app's own kind
        _ui.update { it.copy(picker = null) }
    }

    private var pickerPaused = false

    /** the app left the screen: an open picker stops scanning (battery, android's scan limits). */
    fun onBackground() {
        if (_ui.value.picker == null) return
        pickerPaused = true
        stopPicker()
    }

    /** the app is on screen again: a picker closed by [onBackground] opens and scans again. */
    fun onForeground() {
        if (!pickerPaused) return
        pickerPaused = false
        openPicker()
    }

    /** the visitor chose a device from the picker: only now does the app connect to a real one. */
    fun pick(address: String) {
        val entry = _ui.value.picker?.entries?.firstOrNull { it.address == address } ?: return
        stopPicker()
        log("picked name=${entry.name} address=${entry.address}")
        lostCount = 0
        connect(FoundDevice(entry.address, entry.name, entry.category))
    }

    /** "use the twin" in the picker: stop scanning and stay on (or go back to) the twin. */
    fun closePicker() {
        stopPicker()
        _ui.update { if (it.status == Status.NO_DEVICE) it.copy(status = Status.NONE) else it }
        if (_ui.value.link.source == Source.REAL_DEVICE) backToTwin()
    }

    /** from a real device: let it go (a connected band stops advertising) and choose again. */
    fun switchDevice() {
        backToTwin()
        openPicker()
    }

    fun dismissNotice() {
        _ui.update { it.copy(showNotice = false) }
    }

    /** the result of the system permission dialog. */
    fun onPermissionResult(granted: Boolean, permanentlyDenied: Boolean = false) {
        if (granted) {
            _ui.update { it.copy(permissionBlocked = false) }
            openPicker()
        } else {
            // "don't ask again": android answers at once from now on, only the system settings can help
            _ui.update { it.copy(status = Status.PERMISSION_DENIED, permissionBlocked = permanentlyDenied) }
            log("bluetooth permission denied${if (permanentlyDenied) " for good" else ""}: staying on the twin")
        }
    }

    /** the screen is back in front (say, from the system settings): a permission given there is used at once. */
    fun onReturned() {
        if (_ui.value.permissionBlocked && links.hasPermission()) {
            _ui.update { it.copy(permissionBlocked = false) }
            openPicker()
        }
    }

    fun backToTwin() {
        lostCount = 0
        // the user's own choice: a loss they know about is no longer news
        linkLost = false
        lostSource = null
        connect(null)
    }

    /** connects to [device] when given (a real device the visitor picked), else to the twin. */
    private fun connect(device: FoundDevice?) {
        connectJob?.cancel()
        connectJob = viewModelScope.launch {
            teardown()
            // why the app is not on a real device, shown while it is on the twin
            var why = Status.NONE
            if (device != null) {
                setStatus(Status.NONE, Phase.CONNECTING)
                val talkTo = links.deviceFor(device.category)
                if (talkTo != null && talkTo != config.device) log("picked a ${device.category}: talking to $talkTo")
                if (tryLink(links.realLink(device), Target.Real(device.address, device.name), talkTo)) {
                    _ui.update { it.copy(status = Status.NONE) }
                    return@launch
                }
                why = Status.NO_DEVICE
                log("no real device: ${why.name.lowercase()}")
                setStatus(why, Phase.CONNECTING)
            } else {
                // a reason the picker already gave (bluetooth off, say) stays on screen
                _ui.update { it.copy(link = LinkState(Phase.CONNECTING)) }
            }
            if (tryLink(links.twinLink(), Target.Twin(""))) {
                _ui.update { if (why != Status.NONE) it.copy(status = why) else if (it.status == Status.TWIN_UNREACHABLE) it.copy(status = Status.NONE) else it }
                return@launch
            }
            // nothing answers: the offline demo, clearly simulated
            attach(clients.create(null), null, Target.Offline)
            _ui.update { it.copy(status = Status.TWIN_UNREACHABLE) }
        }
    }

    private fun setStatus(status: Status, phase: Phase) {
        _ui.update { it.copy(status = status, link = LinkState(phase)) }
    }

    private suspend fun tryLink(candidate: Link, target: Target, device: String? = null): Boolean {
        try {
            withTimeout(OPEN_TIMEOUT_MS) { candidate.open() }
        } catch (e: CancellationException) {
            // a timeout is a failed attempt; a cancelled connect (the visitor picked a device meanwhile) stops here
            runCatching { candidate.close() }
            if (e !is TimeoutCancellationException) throw e
            log("link failed: no answer in ${OPEN_TIMEOUT_MS / 1000} s")
            return false
        } catch (e: Exception) {
            log("link failed: ${e.message}")
            runCatching { candidate.close() }
            return false
        }
        // the twin's address is known only after open()
        val shown = if (target is Target.Twin && candidate is TwinSocketLink) Target.Twin(candidate.url ?: "") else target
        // a picked device other than the app's own is gated on its own capabilities, so no command it does not offer is sent
        val caps = if (device != null && device != config.device) capabilitiesOf(device) else capabilities
        attach(clients.create(candidate, device), candidate, shown, caps, device ?: config.device)
        return true
    }

    private suspend fun attach(c: DeviceClient, l: Link?, target: Target, caps: DeviceCapabilities = capabilities, deviceId: String = config.device) {
        client = c
        link = l
        active = caps
        activeDevice = deviceId
        // a real device's name here is the picker's friendly name, never the advertised one
        _ui.update {
            it.copy(gated = FeatureNeeds.gate(config.features, caps), connectedName = (target as? Target.Real)?.name, caps = caps, device = deviceId)
        }
        c.connect(target)
        // the link is back when the kind of device that was lost is connected again
        if (linkLost && c.state.value.source == lostSource) {
            linkLost = false
            lostSource = null
        }
        val named = if (target is Target.Real) " name=${target.name}" else ""
        log("connected source=${c.state.value.source} simulated=${c.readings.value.simulated}$named")
        watchJobs += viewModelScope.launch {
            c.readings.collect { r -> onReadings(r) }
        }
        watchJobs += viewModelScope.launch {
            c.state.collect { s ->
                _ui.update { it.copy(link = s) }
                if (s.phase == Phase.FAILED) onLost()
            }
        }
        l?.let { watchJobs += viewModelScope.launch { it.failures.collect { reason -> log("link lost: $reason"); onLost() } } }
        startFeatures(c)
        // the measurements screen is open while the device changed: list and read again for the new one
        if (measuresOpen) loadMeasures()
    }

    /** the link dropped for good: a real device falls back to the twin; the twin is tried a few times. */
    private fun onLost() {
        // the alert is raised even when the retries are used up: a lost link never fails silently
        if (!linkLost) {
            linkLost = true
            lostSource = _ui.value.link.source
        }
        refreshAlerts()
        if (lostCount >= MAX_LOST) return
        lostCount++
        connect(null)
    }

    private suspend fun startFeatures(c: DeviceClient) {
        val enabled = _ui.value.gated.enabled
        // one step failing (no answer, say) does not stop the next ones
        suspend fun step(name: String, run: suspend () -> Unit) {
            try {
                run()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                log("$name failed: ${e.message}")
            }
        }
        if (active.has("time_sync")) step("time sync") { c.syncTime() }
        if (active.has("battery")) step("battery") { c.readBattery() }
        if (("live" in enabled || "workouts" in enabled) && active.has("live_heart_rate")) {
            step("live heart rate") { c.startLiveHeartRate() }
        }
        // the week is read for the today screen: by itself on the twin (and the offline demo), never on a
        // real device, which is read only when the user asks ("read today's data from the device")
        if (c.state.value.source != Source.REAL_DEVICE) startToday(c)
    }

    private suspend fun loadSleep(c: DeviceClient) {
        val night = c.sleepHistory(0)
        _ui.update { it.copy(sleep = night, sleepLoaded = true) }
    }

    fun refreshSleep() {
        val c = client ?: return
        viewModelScope.launch { runCatching { loadSleep(c) }.onFailure { log("sleep failed: ${it.message}") } }
    }

    private fun onReadings(r: Readings) {
        _ui.update { it.copy(readings = r) }
        // any value from the device counts as data (a not-worn answer is the device talking, but gives no value)
        if (r.heartRate != null || r.battery != null || r.steps != null) markData()
        refreshAlerts()
        // a link that delivers data again is healthy: it may be lost and retried the full number of times again
        val source = client?.state?.value?.source
        if (lostCount > 0 && (source == Source.REAL_DEVICE || source == Source.TWIN) && (r.heartRate != null || r.battery != null)) {
            lostCount = 0
        }
        val bpm = r.heartRate ?: return
        if (r.updatedAtMs != lastHeartAt) {
            lastHeartAt = r.updatedAtMs
            log("heart_rate bpm=$bpm")
        }
        val w = _ui.value.workout
        if (w.running) {
            val zone = Zones.of(bpm, config.maxHr)
            val gap = r.updatedAtMs - lastSampleAt
            val zoneMs = w.zoneMs.toMutableList()
            // readings further apart than the limit are a pause or a gap, not time in a zone
            if (lastSampleAt > 0 && gap in 1..MAX_ZONE_GAP_MS) zoneMs[zone] = zoneMs[zone] + gap
            lastSampleAt = r.updatedAtMs
            _ui.update { it.copy(workout = w.copy(zone = zone, zoneMs = zoneMs)) }
        }
    }

    fun startWorkout() {
        if (_ui.value.workout.running) return
        lastSampleAt = 0
        _ui.update { it.copy(workout = WorkoutUi(running = true, zone = it.readings.heartRate?.let { bpm -> Zones.of(bpm, config.maxHr) })) }
        workoutJob?.cancel()
        workoutJob = viewModelScope.launch {
            while (true) {
                delay(1000)
                _ui.update { it.copy(workout = it.workout.copy(elapsedSec = it.workout.elapsedSec + 1)) }
            }
        }
    }

    fun stopWorkout() {
        workoutJob?.cancel()
        workoutJob = null
        _ui.update { it.copy(workout = it.workout.copy(running = false)) }
    }

    /** the readings as a JSON text for the share sheet. nothing leaves the phone from here. */
    fun exportJson(nowMs: Long = System.currentTimeMillis()): String {
        val s = _ui.value
        return ExportJson.build(config, s.link.source, s.readings, s.sleep, s.steps, s.heartRates, nowMs)
    }

    private suspend fun teardown() {
        watchJobs.forEach { it.cancel() }
        watchJobs.clear()
        measuresJob?.cancel()
        measuresJob = null
        if (measuresOpen) _measures.value = MeasuresUi()
        todayJob?.cancel()
        todayJob = null
        _today.value = TodayUi()
        lastDataAtMs = null
        workoutJob?.cancel()
        workoutJob = null
        val c = client
        val l = link
        client = null
        link = null
        runCatching { c?.stopLiveHeartRate() }
        runCatching { c?.disconnect() }
        runCatching { l?.close() }
        lastHeartAt = -1
        _ui.update { it.copy(readings = Readings(), workout = WorkoutUi(), sleep = null, sleepLoaded = false, steps = emptyList(), heartRates = emptyList()) }
    }

    override fun onCleared() {
        // stop the live measurement so a real band does not keep measuring once the app is gone
        val c = client
        val l = link
        val scope = clientScope
        client = null
        link = null
        // the client's own scope ends only after the disconnect has had its turn
        CoroutineScope(Dispatchers.Default).launch {
            try {
                runCatching { withTimeout(CLEAR_TIMEOUT_MS) { c?.disconnect() } }
                runCatching { withTimeout(CLEAR_TIMEOUT_MS) { l?.close() } }
            } finally {
                scope?.cancel()
            }
        }
        super.onCleared()
    }

    companion object {
        const val TAG = "MOQ1App"

        /** logs under [TAG]: pass it only in a debuggable build (the emulator check reads these lines). */
        val debugLog: (String) -> Unit = { Log.i(TAG, it) }
        const val HISTORY_DAYS = 7
        private const val OPEN_TIMEOUT_MS = 20_000L
        private const val REFRESH_MS = 1_000L
        private const val HELD_REFRESH_MS = 5_000L
        private const val ALERT_REFRESH_MS = 60_000L

        /** the category of a device id ("band", "ring"), null when the SDK does not know the id. */
        fun kindOf(deviceId: String): String? = runCatching { Moq1Sdk.deviceInfo(deviceId).category }.getOrNull()

        /** statuses that opening the picker makes stale. */
        private val PICKER_CLEARS = setOf(Status.BLUETOOTH_OFF, Status.PERMISSION_DENIED, Status.NO_DEVICE)
        private const val MAX_ZONE_GAP_MS = 10_000L
        private const val MAX_LOST = 3
        private const val CLEAR_TIMEOUT_MS = 2_000L
    }
}

/** true when the state shows the values of a device that were not read from one. */
fun UiState.isSimulated(): Boolean = readings.simulated || link.source == Source.SIMULATED
