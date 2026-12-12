package dev.moq1.whitelabel.device

import kotlinx.coroutines.CoroutineScope

/**
 * the made-up values of the simulated fallback. they are plausible and deterministic, and every
 * screen that shows them says "simulated". they are never presented as a reading.
 */
object DemoValues {
    const val STEPS = 4218
    const val DISTANCE_M = 3100
    const val BATTERY = 76
    const val SPO2 = 97
    const val HRV = 42
    const val FIRMWARE = "simulated"

    /** a heart rate that wanders between 62 and 84 bpm. */
    fun heartRate(tick: Int): Int = 62 + (tick * 7) % 23

    fun steps(dayOffset: Int): Int = STEPS + 1500 - dayOffset * 610 + (dayOffset % 2) * 900

    fun averageHeartRate(dayOffset: Int): Int = 64 + (dayOffset * 5) % 9

    /** a simulated day of the steps history: a few brisk 15-minute slots among easy ones. */
    fun activity(dayOffset: Int): ActivityDay {
        val total = steps(dayOffset)
        val brisk = 1 + dayOffset % 3
        val easy = List(12) { maxOf(0, total - brisk * 1_100) / 12 }
        val slots = List(brisk) { 1_100 } + easy
        return ActivityDay(dayOffset, slots.sum(), slots.sum() * 3 / 4, slots.sum() / 25, slots)
    }

    /** a simulated heart-rate log: low at night, higher by day, a hard hour and a half at 17:30. */
    fun heartRateDay(dayOffset: Int): SamplesDay {
        val values = List(288) { i ->
            when {
                i < 84 -> 52 + (i + dayOffset) % 5
                i in 210..227 -> 128 + (i + dayOffset) % 9
                else -> 68 + (i * 7 + dayOffset) % 25
            }
        }
        return SamplesDay(dayOffset, values, 5)
    }

    /** a simulated HRV log, one value every 30 minutes. */
    fun hrvDay(dayOffset: Int): SamplesDay = SamplesDay(dayOffset, List(48) { 38 + (it * 3 + dayOffset * 2) % 15 }, 30)

    fun spo2(dayOffset: Int): Spo2Day = Spo2Day(dayOffset, 94 + dayOffset % 2, 99)

    fun temperature(dayOffset: Int): TemperatureDay = TemperatureDay(dayOffset, 33.6 + 0.1 * (dayOffset % 3), 40)

    /** seven simulated nights; none beyond that. */
    fun sleep(dayOffset: Int, simulated: Boolean = true): SleepSummary? {
        if (dayOffset !in 0..6) return null
        val deep = 78 + dayOffset * 4
        val light = 230 - dayOffset * 6
        val rem = 92 - dayOffset * 2
        val awake = 24 + dayOffset
        return SleepSummary(dayOffset, deep + light + rem, deep, light, rem, awake, simulated)
    }

    /** the simulated client the app falls back to; its values say "simulated" on screen. */
    fun client(scope: CoroutineScope): DeviceClient = FakeDeviceClient(scope = scope, autoTick = true, simulated = true)
}

/** builds a protocol-backed client for a link. */
fun interface ProtocolClientProvider {
    fun create(link: Link): DeviceClient
}

/**
 * the one place that decides which [DeviceClient] the app uses: a link (real BLE or the twin's
 * socket) gets the protocol client, [SdkDeviceClient], whose values are read from the device; no
 * link at all gets [DemoValues], the simulated fallback, marked simulated everywhere it is shown.
 * [protocol] is replaced by a test.
 */
class DeviceClientFactory(
    private val scope: CoroutineScope,
    deviceId: String,
    /** where the protocol client's progress lines go. */
    log: (String) -> Unit = {},
    private val protocol: ProtocolClientProvider = ProtocolClientProvider { link -> SdkDeviceClient(deviceId, link, scope, log = log) },
    /** the protocol client for another device of the platform (a ring picked by a band config). */
    private val protocolFor: (String) -> ProtocolClientProvider = { id -> ProtocolClientProvider { link -> SdkDeviceClient(id, link, scope, log = log) } },
) {
    private val ownDevice = deviceId

    /** [device] is the device to talk to when it differs from the app's own; null or the same id uses the app's. */
    fun create(link: Link?, device: String? = null): DeviceClient = when {
        link == null -> DemoValues.client(scope)
        device != null && device != ownDevice -> protocolFor(device).create(link)
        else -> protocol.create(link)
    }
}
