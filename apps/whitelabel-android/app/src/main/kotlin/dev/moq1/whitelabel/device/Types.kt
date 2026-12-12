package dev.moq1.whitelabel.device

import dev.moq1.sdk.MeasureSettings
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.emptyFlow
import java.util.UUID

/** where the values come from. */
enum class Source { REAL_DEVICE, TWIN, SIMULATED }

/** what to connect to. */
sealed interface Target {
    data class Real(val address: String, val name: String) : Target
    data class Twin(val url: String) : Target

    /** no link at all: the offline demo with simulated values. */
    data object Offline : Target
}

enum class Phase { IDLE, SCANNING, CONNECTING, CONNECTED, FAILED }

data class LinkState(val phase: Phase = Phase.IDLE, val source: Source? = null, val detail: String? = null)

/** the latest values. `simulated` is true when they were not read from a device: the UI says so. */
data class Readings(
    val heartRate: Int? = null,
    val steps: Int? = null,
    val distanceM: Int? = null,
    val battery: Int? = null,
    val charging: Boolean? = null,
    val spo2: Int? = null,
    val hrv: Int? = null,
    val firmware: String? = null,
    /**
     * the device answered the live heart-rate start with the spec's "not worn" error code and has
     * not given a value since; null until the device said either.
     */
    val notWorn: Boolean? = null,
    val simulated: Boolean = false,
    /** when the heart rate was taken, in milliseconds. */
    val updatedAtMs: Long = 0,
)

/** minutes of sleep by stage for one night; `dayOffset` 0 is last night. */
data class SleepSummary(
    val dayOffset: Int,
    val totalMin: Int,
    val deepMin: Int,
    val lightMin: Int,
    val remMin: Int,
    val awakeMin: Int,
    val simulated: Boolean,
)

/** one day of a history, `dayOffset` 0 is today. */
data class DayValue(val dayOffset: Int, val value: Int)

/**
 * one day of the steps history. [slotSteps] holds the steps of each 15-minute slot the device reported
 * (slots with nothing are not sent). [distanceM] and [calories] are sums of the slots; the calorie unit
 * and scale are not settled in the spec, so the number is only as good as that.
 */
data class ActivityDay(val dayOffset: Int, val steps: Int, val distanceM: Int?, val calories: Int?, val slotSteps: List<Int>)

/** a day's log of one value every [intervalMin] minutes from midnight; 0 is no reading. */
data class SamplesDay(val dayOffset: Int, val values: List<Int>, val intervalMin: Int)

/** the lowest and highest SpO2 percentage of a day (no reading is left out). */
data class Spo2Day(val dayOffset: Int, val low: Int, val high: Int)

/** the skin temperature of a day: the mean and the number of readings behind it. */
data class TemperatureDay(val dayOffset: Int, val meanC: Double, val readings: Int)

/** a device found by the scan; `category` ("band", "ring") comes from the advertised service, null when it named none. */
data class FoundDevice(val address: String, val name: String, val category: String? = null)

/**
 * what the screens need from a device. an implementation turns these into protocol traffic over
 * a [Link]; the screens never see bytes. [FakeDeviceClient] is the simulated one.
 */
interface DeviceClient {
    val state: StateFlow<LinkState>
    val readings: StateFlow<Readings>

    suspend fun connect(target: Target)

    suspend fun disconnect()

    suspend fun startLiveHeartRate()

    suspend fun stopLiveHeartRate()

    suspend fun syncTime()

    suspend fun readBattery()

    suspend fun findDevice()

    /** last night is 0; null when the device has nothing for that night. */
    suspend fun sleepHistory(dayOffset: Int): SleepSummary?

    /** steps of the last [days] days, newest first. */
    suspend fun stepsHistory(days: Int): List<DayValue>

    /** average heart rate of the last [days] days, newest first. */
    suspend fun heartRateHistory(days: Int): List<DayValue>

    /** steps, distance and calories per day of the last [days] days, newest first; days with nothing are left out. */
    suspend fun activityHistory(days: Int): List<ActivityDay> =
        stepsHistory(days).map { ActivityDay(it.dayOffset, it.value, null, null, emptyList()) }

    /** the nights of the last [days] days, newest first (0 is last night); nights with nothing are left out. */
    suspend fun sleepNights(days: Int): List<SleepSummary> = (0 until days).mapNotNull { sleepHistory(it) }

    /** the heart-rate log of one day (0 is today); null when the device has nothing for it. */
    suspend fun heartRateSamples(dayOffset: Int): SamplesDay? = null

    /** the HRV log of one day (0 is today); null when the device has nothing for it. */
    suspend fun hrvSamples(dayOffset: Int): SamplesDay? = null

    /** the SpO2 log of the last [days] days, newest first. a device without it cannot answer. */
    suspend fun spo2History(days: Int): List<Spo2Day> = throw LinkException("no SpO2 history on this client")

    /** the skin-temperature log of the last [days] days, newest first. a device without it cannot answer. */
    suspend fun temperatureHistory(days: Int): List<TemperatureDay> = throw LinkException("no temperature history on this client")

    /**
     * the support flags the device's set_time answer set, as full paths like the SDK's
     * `Measure.supportFlag` (`set_time.feature_flags_4.supports_stress`), or null
     * until that answer arrived. a flag that is not in the set was reported as not supported.
     */
    val support: StateFlow<Set<String>?> get() = MutableStateFlow(null)

    /** reads one measure's automatic-measurement setting. a client without a protocol cannot. */
    suspend fun readMeasure(settings: MeasureSettings): MeasureValue = throw LinkException("no device to read from")

    /** writes one measure's setting ([intervalMin] only when the measure has an interval field). */
    suspend fun writeMeasure(settings: MeasureSettings, on: Boolean, intervalMin: Int?): Unit = throw LinkException("no device to write to")
}

/** what a device says about one measure's automatic measurement. */
data class MeasureValue(val enabled: Boolean, val intervalMin: Int?)

/** byte transport to a device: a BLE connection or the twin's websocket. no protocol knowledge. */
interface Link {
    suspend fun open()

    suspend fun write(characteristic: UUID, bytes: ByteArray, withResponse: Boolean)

    suspend fun read(characteristic: UUID): ByteArray

    fun notifications(): Flow<Pair<UUID, ByteArray>>

    suspend fun close()

    /** a reason each time the link is lost for good (after the retries); nothing for links that never retry. */
    val failures: Flow<String> get() = emptyFlow()

    /** emitted each time the link came back by itself after a drop, once its notifications work again. */
    val reconnects: Flow<Unit> get() = emptyFlow()
}

/** a byte array cut into pieces of at most [LinkSpec.WRITE_CHUNK] bytes (one piece when it fits). */
fun chunkBytes(bytes: ByteArray): List<ByteArray> {
    if (bytes.size <= LinkSpec.WRITE_CHUNK) return listOf(bytes)
    return bytes.toList().chunked(LinkSpec.WRITE_CHUNK).map { it.toByteArray() }
}

/** a failed link operation: the message is for logs and for the status line. */
class LinkException(message: String, cause: Throwable? = null) : Exception(message, cause)
