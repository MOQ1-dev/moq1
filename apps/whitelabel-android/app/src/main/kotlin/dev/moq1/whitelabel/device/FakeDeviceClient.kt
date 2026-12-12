package dev.moq1.whitelabel.device

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * a device client that makes values up. used for unit tests, compose previews and, through
 * [DemoValues], as the clearly marked fallback when there is no link at all. every
 * reading it produces has `simulated = true` unless [simulated] is turned off in a test.
 */
class FakeDeviceClient(
    private val scope: CoroutineScope? = null,
    /** when true and a [scope] is given, live heart rate changes by itself every [tickMs]. */
    private val autoTick: Boolean = false,
    private val tickMs: Long = 1000,
    private val simulated: Boolean = true,
    private val clock: () -> Long = System::currentTimeMillis,
) : DeviceClient {
    private val _state = MutableStateFlow(LinkState())
    private val _readings = MutableStateFlow(Readings(simulated = simulated))
    override val state: StateFlow<LinkState> = _state.asStateFlow()
    override val readings: StateFlow<Readings> = _readings.asStateFlow()

    private var ticker: Job? = null
    private var tick = 0

    /** what a test can look at. */
    var liveHeartRate = false
        private set
    var timeSynced = false
        private set
    var findCount = 0
        private set
    var connectedTo: Target? = null
        private set

    override suspend fun connect(target: Target) {
        connectedTo = target
        val source = when (target) {
            is Target.Real -> Source.REAL_DEVICE
            is Target.Twin -> Source.TWIN
            Target.Offline -> Source.SIMULATED
        }
        _readings.update {
            it.copy(
                steps = DemoValues.STEPS,
                distanceM = DemoValues.DISTANCE_M,
                battery = DemoValues.BATTERY,
                charging = false,
                spo2 = DemoValues.SPO2,
                hrv = DemoValues.HRV,
                firmware = DemoValues.FIRMWARE,
                simulated = simulated,
            )
        }
        _state.value = LinkState(Phase.CONNECTED, source)
    }

    /** true once a test (or the app) has disconnected this client. */
    @Volatile
    var disconnected = false
        private set

    override suspend fun disconnect() {
        disconnected = true
        stopLiveHeartRate()
        _state.value = LinkState(Phase.IDLE)
    }

    override suspend fun startLiveHeartRate() {
        liveHeartRate = true
        emitHeartRate(DemoValues.heartRate(tick++))
        if (autoTick && scope != null && ticker == null) {
            ticker = scope.launch {
                while (true) {
                    delay(tickMs)
                    emitHeartRate(DemoValues.heartRate(tick++))
                }
            }
        }
    }

    override suspend fun stopLiveHeartRate() {
        liveHeartRate = false
        ticker?.cancel()
        ticker = null
    }

    override suspend fun syncTime() {
        timeSynced = true
    }

    override suspend fun readBattery() {
        _readings.update { it.copy(battery = DemoValues.BATTERY, charging = false) }
    }

    override suspend fun findDevice() {
        findCount++
    }

    override suspend fun sleepHistory(dayOffset: Int): SleepSummary? = DemoValues.sleep(dayOffset, simulated)

    override suspend fun stepsHistory(days: Int): List<DayValue> =
        (0 until days).map { DayValue(it, DemoValues.steps(it)) }

    override suspend fun heartRateHistory(days: Int): List<DayValue> =
        (0 until days).map { DayValue(it, DemoValues.averageHeartRate(it)) }

    override suspend fun activityHistory(days: Int): List<ActivityDay> = (0 until days).map { DemoValues.activity(it) }

    override suspend fun heartRateSamples(dayOffset: Int): SamplesDay? =
        if (dayOffset in 0..6) DemoValues.heartRateDay(dayOffset) else null

    override suspend fun hrvSamples(dayOffset: Int): SamplesDay? =
        if (dayOffset in 0..6) DemoValues.hrvDay(dayOffset) else null

    override suspend fun spo2History(days: Int): List<Spo2Day> = (0 until days).map { DemoValues.spo2(it) }

    override suspend fun temperatureHistory(days: Int): List<TemperatureDay> = (0 until days).map { DemoValues.temperature(it) }

    /** a test (or a preview) sets the live heart rate directly. */
    fun emitHeartRate(bpm: Int, atMs: Long = clock()) {
        _readings.update { it.copy(heartRate = bpm, updatedAtMs = atMs) }
    }

    /** a test changes other values directly. */
    fun update(change: (Readings) -> Readings) {
        _readings.update(change)
    }

    /** a test makes the link fail, as a lost connection would. */
    fun fail(reason: String) {
        _state.value = LinkState(Phase.FAILED, _state.value.source, reason)
    }
}
