package dev.moq1.whitelabel

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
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
import dev.moq1.whitelabel.device.ScanOutcome
import dev.moq1.whitelabel.device.SleepSummary
import dev.moq1.whitelabel.device.Source
import dev.moq1.whitelabel.device.Target
import dev.moq1.whitelabel.device.TwinSocketLink
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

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

data class UiState(
    val link: LinkState = LinkState(),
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
)

/**
 * state and actions of the one screen. the order of connecting is: a real device (when the
 * bluetooth permission is granted and one is found in [scanTimeoutMs]), else the twin, else the
 * offline demo with simulated values.
 */
class AppViewModel(
    val config: ResolvedConfig,
    val capabilities: DeviceCapabilities,
    private val links: LinkFactory,
    private val clients: DeviceClientFactory,
    private val scanTimeoutMs: Long = 10_000,
    /** where progress lines go. the app passes [debugLog]; a release build logs nothing (heart rates are health data). */
    private val log: (String) -> Unit = {},
    /** the scope the clients of [clients] run in; it ends when this view model does. */
    private val clientScope: CoroutineScope? = null,
) : ViewModel() {
    private val _ui = MutableStateFlow(UiState(gated = FeatureNeeds.gate(config.features, capabilities)))
    val ui: StateFlow<UiState> = _ui.asStateFlow()

    private var connectJob: Job? = null
    private var watchJobs = mutableListOf<Job>()
    private var workoutJob: Job? = null
    private var client: DeviceClient? = null
    private var link: Link? = null
    private var lastHeartAt = -1L
    private var lastSampleAt = 0L
    private var lostCount = 0
    private var started = false

    /** call once when the screen first shows. */
    fun start() {
        if (started) return
        started = true
        if (links.hasPermission()) {
            connect(preferReal = true)
        } else {
            // the app is usable at once on the twin; the notice offers the real device
            _ui.update { it.copy(showNotice = true) }
            connect(preferReal = false)
        }
    }

    /** "connect real device": with the permission, scan now; without it, show the notice first. */
    fun requestReal() {
        when {
            links.hasPermission() -> connect(preferReal = true)
            // the system dialog would not show again: the settings line is the way out
            _ui.value.permissionBlocked -> _ui.update { it.copy(status = Status.PERMISSION_DENIED) }
            else -> _ui.update { it.copy(showNotice = true) }
        }
    }

    fun dismissNotice() {
        _ui.update { it.copy(showNotice = false) }
    }

    /** the result of the system permission dialog. */
    fun onPermissionResult(granted: Boolean, permanentlyDenied: Boolean = false) {
        if (granted) {
            _ui.update { it.copy(permissionBlocked = false) }
            connect(preferReal = true)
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
            connect(preferReal = true)
        }
    }

    fun backToTwin() {
        lostCount = 0
        connect(preferReal = false)
    }

    private fun connect(preferReal: Boolean) {
        connectJob?.cancel()
        connectJob = viewModelScope.launch {
            teardown()
            // why the app is not on a real device, shown while it is on the twin
            var why = Status.NONE
            if (preferReal) {
                setStatus(Status.SCANNING, Phase.SCANNING)
                when (val found = links.findRealDevice(scanTimeoutMs)) {
                    is ScanOutcome.Found -> {
                        val d = found.device
                        setStatus(Status.NONE, Phase.CONNECTING)
                        if (tryLink(links.realLink(d), Target.Real(d.address, d.name))) {
                            _ui.update { it.copy(status = Status.NONE) }
                            return@launch
                        }
                        why = Status.NO_DEVICE
                    }
                    ScanOutcome.NotFound -> why = Status.NO_DEVICE
                    ScanOutcome.BluetoothOff -> why = Status.BLUETOOTH_OFF
                    ScanOutcome.NoPermission -> why = Status.PERMISSION_DENIED
                }
                log("no real device: ${why.name.lowercase()}")
            }
            setStatus(why, Phase.CONNECTING)
            if (tryLink(links.twinLink(), Target.Twin(""))) {
                _ui.update { it.copy(status = why) }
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

    private suspend fun tryLink(candidate: Link, target: Target): Boolean {
        try {
            withTimeout(OPEN_TIMEOUT_MS) { candidate.open() }
        } catch (e: Exception) {
            log("link failed: ${e.message}")
            runCatching { candidate.close() }
            return false
        }
        // the twin's address is known only after open()
        val shown = if (target is Target.Twin && candidate is TwinSocketLink) Target.Twin(candidate.url ?: "") else target
        attach(clients.create(candidate), candidate, shown)
        return true
    }

    private suspend fun attach(c: DeviceClient, l: Link?, target: Target) {
        client = c
        link = l
        c.connect(target)
        log("connected source=${c.state.value.source} simulated=${c.readings.value.simulated}")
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
    }

    /** the link dropped for good: a real device falls back to the twin; the twin is tried a few times. */
    private fun onLost() {
        if (lostCount >= MAX_LOST) return
        lostCount++
        connect(preferReal = false)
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
        if (capabilities.has("time_sync")) step("time sync") { c.syncTime() }
        if (capabilities.has("battery")) step("battery") { c.readBattery() }
        if (("live" in enabled || "workouts" in enabled) && capabilities.has("live_heart_rate")) {
            step("live heart rate") { c.startLiveHeartRate() }
        }
        if ("sleep" in enabled) step("sleep") { loadSleep(c) }
        if ("history" in enabled) step("history") { loadHistory(c) }
    }

    private suspend fun loadSleep(c: DeviceClient) {
        val night = c.sleepHistory(0)
        _ui.update { it.copy(sleep = night, sleepLoaded = true) }
    }

    private suspend fun loadHistory(c: DeviceClient) {
        val steps = if (capabilities.has("steps_history")) c.stepsHistory(HISTORY_DAYS) else emptyList()
        val hr = if (capabilities.has("heart_rate_history")) c.heartRateHistory(HISTORY_DAYS) else emptyList()
        _ui.update { it.copy(steps = steps, heartRates = hr) }
    }

    fun refreshSleep() {
        val c = client ?: return
        viewModelScope.launch { runCatching { loadSleep(c) }.onFailure { log("sleep failed: ${it.message}") } }
    }

    private fun onReadings(r: Readings) {
        _ui.update { it.copy(readings = r) }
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
        private const val MAX_ZONE_GAP_MS = 10_000L
        private const val MAX_LOST = 3
        private const val CLEAR_TIMEOUT_MS = 2_000L
    }
}

/** true when the state shows the values of a device that were not read from one. */
fun UiState.isSimulated(): Boolean = readings.simulated || link.source == Source.SIMULATED
