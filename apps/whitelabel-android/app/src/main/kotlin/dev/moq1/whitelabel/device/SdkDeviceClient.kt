package dev.moq1.whitelabel.device

import dev.moq1.sdk.AssemblyError
import dev.moq1.sdk.Assembled
import dev.moq1.sdk.Assembler
import dev.moq1.sdk.CodecError
import dev.moq1.sdk.Decoded
import dev.moq1.sdk.Direction
import dev.moq1.sdk.LengthPrefixedFraming
import dev.moq1.sdk.MeasureSettings
import dev.moq1.sdk.Moq1Sdk
import dev.moq1.sdk.Reassembler
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneOffset
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * the names the client uses from the spec: commands, packet kinds, fields and enum values. only
 * names; every byte behind them comes from the SDK's codec (the same names as the web app's
 * `names.ts`).
 */
private object Spec {
    const val SET_TIME = "set_time"
    const val BATTERY = "battery"
    const val FIND_DEVICE = "find_device"
    const val FIRMWARE = "firmware_version"
    const val LIVE_START = "realtime_start"
    const val LIVE_KEEPALIVE = "realtime_keepalive"
    const val SLEEP_HISTORY = "sleep_history"
    const val STEPS_HISTORY = "steps_history"
    const val HEART_RATE_HISTORY = "heart_rate_history"
    const val HRV_HISTORY = "hrv_history"
    const val SPO2_HISTORY = "spo2_history"
    const val TEMPERATURE_HISTORY = "temperature_history"
    const val REPORT = "device_report"
    const val REPORT_BATTERY = "battery"
    const val REPORT_ACTIVITY = "live_activity"
    const val HEART_RATE = "heart_rate"
    const val SPO2 = "spo2"
    const val HRV = "hrv"
    const val ACTION = "action"
    const val ACTION_READ = "read"
    const val ACTION_WRITE = "write"
    const val ACTION_START = "start"
    const val ACTION_STOP = "stop"
    const val NOT_WORN = "not_worn"
    const val STEPS_SLOT = "slot"
}

/** the answer to one request: the decoded packet, and the assembled answer of a multi-packet one. */
private class Answer(val decoded: Decoded, val assembled: Assembled?)

/** one request waiting for its answer; the protocol allows one at a time. */
private class Pending(val command: String, private val assembler: Assembler?) {
    val result = CompletableDeferred<Answer>()

    fun offer(raw: ByteArray, decoded: Decoded) {
        if (assembler == null) {
            result.complete(Answer(decoded, null))
            return
        }
        try {
            if (assembler.feed(raw)) result.complete(Answer(decoded, assembler.result()))
        } catch (e: AssemblyError) {
            result.completeExceptionally(e)
        }
    }
}

/**
 * the [DeviceClient] that talks the device's protocol over a [Link], through the SDK's codec for
 * [deviceId]: requests are written to the characteristic the codec names, notifications of every
 * notify characteristic are decoded (big-data messages are reassembled first) and matched to the
 * request waiting for them, one request at a time. the values are read from the device (the real
 * one, or the twin), never made up: `simulated` is false. every field this reads is below
 * `verified` in the spec, so the values are to be checked on the real device.
 */
class SdkDeviceClient(
    deviceId: String,
    private val link: Link,
    private val scope: CoroutineScope,
    /** how long a single answer may take. */
    private val answerMs: Long = 4_000,
    /** how long a history answer (several packets) may take. */
    private val historyMs: Long = 8_000,
    /** time between the keep-alives of the live measurement. */
    private val keepaliveMs: Long = 10_000,
    private val clock: () -> Long = System::currentTimeMillis,
    /** the phone's local time, sent to the device and used to name days. */
    private val now: () -> LocalDateTime = { LocalDateTime.now() },
    /** where progress lines go; never values (readings are health data). */
    private val log: (String) -> Unit = {},
    /** wait before the one repeat of a live start that was answered with an error flag. */
    private val startRetryMs: Long = 2_000,
    /** an error answer counts only this long after a start was sent. */
    private val startRetryWindowMs: Long = 5_000,
) : DeviceClient {
    private val codec = Moq1Sdk.codec(deviceId)

    private val _state = MutableStateFlow(LinkState())
    private val _readings = MutableStateFlow(Readings(simulated = false))
    override val state: StateFlow<LinkState> = _state.asStateFlow()
    override val readings: StateFlow<Readings> = _readings.asStateFlow()

    private val _support = MutableStateFlow<Set<String>?>(null)

    private val gate = Mutex()

    @Volatile
    private var pending: Pending? = null
    private val reassemblers = ConcurrentHashMap<String, Reassembler>()
    private var collector: Job? = null
    private var keepalive: Job? = null
    private var reconnectWatcher: Job? = null

    /** the live heart rate was started and not stopped: it must be started again after a reconnect. */
    @Volatile
    private var liveOn = false

    /** when the live start was sent, whether it was already repeated, and the repeat waiting. */
    @Volatile
    private var startedAtMs = 0L

    @Volatile
    private var startRetried = false

    @Volatile
    private var retryStart: Job? = null

    // --- connect and disconnect

    override suspend fun connect(target: Target) {
        val source = when (target) {
            is Target.Real -> Source.REAL_DEVICE
            is Target.Twin -> Source.TWIN
            Target.Offline -> Source.SIMULATED
        }
        collector?.cancel()
        // undispatched: listening has started before the first request is written
        collector = scope.launch(start = CoroutineStart.UNDISPATCHED) {
            link.notifications().collect { (characteristic, bytes) ->
                try {
                    onNotify(characteristic, bytes)
                } catch (e: Exception) {
                    log("a notification could not be handled: ${e.message}")
                }
            }
        }
        // a link that came back by itself: the band does not resume the live measurement, so start it again
        reconnectWatcher?.cancel()
        reconnectWatcher = scope.launch(start = CoroutineStart.UNDISPATCHED) {
            link.reconnects.collect {
                reassemblers.clear() // half a message from before the drop is no use
                if (liveOn) {
                    try {
                        startLiveHeartRate()
                        log("link came back: live heart rate started again")
                    } catch (e: CancellationException) {
                        throw e
                    } catch (e: Exception) {
                        log("live heart rate not restarted after the reconnect: ${e.message}")
                    }
                }
            }
        }
        _state.value = LinkState(Phase.CONNECTED, source)
        readFirmware()
    }

    override suspend fun disconnect() {
        stopLiveHeartRate()
        reconnectWatcher?.cancel()
        reconnectWatcher = null
        collector?.cancel()
        collector = null
        _state.value = LinkState(Phase.IDLE)
    }

    private suspend fun readFirmware() {
        if (!codec.commands.containsKey(Spec.FIRMWARE)) return
        try {
            val bytes = withTimeout(answerMs) { link.read(UUID.fromString(codec.characteristicOf(Spec.FIRMWARE).uuid)) }
            val text = codec.decodeRead(Spec.FIRMWARE, bytes).fields["version"] as? String
            if (!text.isNullOrBlank()) _readings.update { it.copy(firmware = text) }
        } catch (e: Exception) {
            log("firmware version not read: ${e.message}")
        }
    }

    // --- the live heart rate

    override suspend fun startLiveHeartRate() {
        retryStart?.cancel()
        retryStart = null
        startRetried = false
        startedAtMs = clock()
        // on before the send, so an error answer that arrives during the send is not ignored
        val wasOn = liveOn
        liveOn = true
        try {
            send(Spec.LIVE_START, mapOf("data_type" to Spec.HEART_RATE, "action" to Spec.ACTION_START))
        } catch (e: Throwable) {
            liveOn = wasOn
            throw e
        }
        if (!codec.commands.containsKey(Spec.LIVE_KEEPALIVE)) return
        keepalive?.cancel()
        keepalive = scope.launch {
            while (true) {
                delay(keepaliveMs)
                try {
                    send(Spec.LIVE_KEEPALIVE)
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    log("keep-alive failed: ${e.message}")
                }
            }
        }
    }

    /**
     * an answer to the start (or a keep-alive) with the spec's error flag, in the first seconds of
     * the measurement: one ring answered its first start that way and streamed after a second one.
     * the start is sent once more after a short wait, never more than once per start.
     */
    private fun onErrorAnswer(command: String?) {
        if (!liveOn || startRetried || retryStart != null) return
        if (command != Spec.LIVE_START && command != Spec.LIVE_KEEPALIVE) return
        if (clock() - startedAtMs > startRetryWindowMs) return
        startRetried = true
        retryStart = scope.launch {
            delay(startRetryMs)
            try {
                if (liveOn) {
                    startedAtMs = clock()
                    send(Spec.LIVE_START, mapOf("data_type" to Spec.HEART_RATE, "action" to Spec.ACTION_START))
                    log("live heart rate started again after an error answer")
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                log("live heart rate not started again: ${e.message}")
            } finally {
                // only this job's own handle: a newer start may have set its own meanwhile
                if (retryStart === coroutineContext[Job]) retryStart = null
            }
        }
    }

    override suspend fun stopLiveHeartRate() {
        liveOn = false
        retryStart?.cancel()
        retryStart = null
        keepalive?.cancel()
        keepalive = null
        // the stop action of the same command that started it; best effort, a lost link is fine
        try {
            withTimeout(STOP_MS) {
                send(Spec.LIVE_START, mapOf("data_type" to Spec.HEART_RATE, "action" to Spec.ACTION_STOP))
            }
        } catch (e: TimeoutCancellationException) {
            currentCoroutineContext().ensureActive() // our own timeout is fine, a cancelled caller is not
            log("stop not sent: ${e.message}")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            log("stop not sent: ${e.message}")
        }
        _readings.update { it.copy(heartRate = null) }
    }

    // --- requests with one answer

    override suspend fun syncTime() {
        val t = now()
        ask(
            Spec.SET_TIME,
            mapOf(
                "year" to t.year - 2000,
                "month" to t.monthValue,
                "day" to t.dayOfMonth,
                "hour" to t.hour,
                "minute" to t.minute,
                "second" to t.second,
            ),
            answerMs,
        )
    }

    override suspend fun readBattery() {
        ask(Spec.BATTERY, emptyMap(), answerMs) // the answer is applied to the readings on arrival
    }

    override suspend fun findDevice() {
        send(Spec.FIND_DEVICE)
    }

    // --- measure settings

    override val support: StateFlow<Set<String>?> = _support.asStateFlow()

    override suspend fun readMeasure(settings: MeasureSettings): MeasureValue {
        val d = ask(settings.command, mapOf(Spec.ACTION to Spec.ACTION_READ), answerMs).decoded
        val raw = d.fields[settings.enabledField]
        val on = when (raw) {
            settings.onValue -> true
            settings.offValue -> false
            else -> throw LinkException("${settings.command}: unexpected value for ${settings.enabledField}")
        }
        val interval = settings.intervalField?.let { whole(d.fields[it]) }
        return MeasureValue(on, interval)
    }

    override suspend fun writeMeasure(settings: MeasureSettings, on: Boolean, intervalMin: Int?) {
        val fields = HashMap<String, Any?>()
        fields[Spec.ACTION] = Spec.ACTION_WRITE
        fields[settings.enabledField] = if (on) settings.onValue else settings.offValue
        val intervalField = settings.intervalField
        if (intervalField != null && intervalMin != null) fields[intervalField] = intervalMin
        ask(settings.command, fields, answerMs)
    }

    // --- histories

    override suspend fun sleepHistory(dayOffset: Int): SleepSummary? =
        nightsOf(ask(Spec.SLEEP_HISTORY, emptyMap(), historyMs).decoded).firstOrNull { it.dayOffset == dayOffset }

    /** one request for every night the device sends (the answer holds them all). */
    override suspend fun sleepNights(days: Int): List<SleepSummary> =
        nightsOf(ask(Spec.SLEEP_HISTORY, emptyMap(), historyMs).decoded).filter { it.dayOffset < days }.sortedBy { it.dayOffset }

    private fun nightsOf(d: Decoded): List<SleepSummary> {
        val out = ArrayList<SleepSummary>()
        for (raw in d.fields["days"] as? List<*> ?: return out) {
            val day = raw as? Map<*, *> ?: continue
            val offset = whole(day["days_ago"]) ?: continue
            val minutes = HashMap<String, Int>()
            for (s in day["stages"] as? List<*> ?: emptyList<Any?>()) {
                val stage = s as? Map<*, *> ?: continue
                // a stage the spec does not name arrives as a number and is not counted
                val name = stage["stage"] as? String ?: continue
                minutes[name] = (minutes[name] ?: 0) + (whole(stage["minutes"]) ?: 0)
            }
            val deep = minutes["deep"] ?: 0
            val light = minutes["light"] ?: 0
            val rem = minutes["rem"] ?: 0
            // the first night listed for a day wins, as before
            if (out.none { it.dayOffset == offset }) {
                out += SleepSummary(offset, deep + light + rem, deep, light, rem, minutes["awake"] ?: 0, simulated = false)
            }
        }
        return out
    }

    override suspend fun activityHistory(days: Int): List<ActivityDay> = walk(days) { offset ->
        val answer = ask(Spec.STEPS_HISTORY, mapOf("day_offset" to offset), historyMs).assembled
        if (answer == null || answer.noData) {
            null
        } else {
            val slots = answer.byKind[Spec.STEPS_SLOT].orEmpty()
            val perSlot = slots.map { whole(it["steps"]) ?: 0 }
            ActivityDay(
                offset,
                perSlot.sum(),
                slots.sumOf { whole(it["distance"]) ?: 0 },
                slots.sumOf { whole(it["calories"]) ?: 0 },
                perSlot,
            )
        }
    }

    override suspend fun heartRateSamples(dayOffset: Int): SamplesDay? {
        val answer = ask(Spec.HEART_RATE_HISTORY, mapOf("day_start" to dayStart(dayOffset)), historyMs).assembled
        return samplesOf(answer, dayOffset, DEFAULT_HR_INTERVAL_MIN)
    }

    override suspend fun hrvSamples(dayOffset: Int): SamplesDay? {
        val answer = ask(Spec.HRV_HISTORY, mapOf("day_offset" to dayOffset), historyMs).assembled
        return samplesOf(answer, dayOffset, DEFAULT_HRV_INTERVAL_MIN)
    }

    /** the values of a multi-packet log in packet order, and the interval its header names (else the spec's). */
    private fun samplesOf(answer: Assembled?, dayOffset: Int, defaultIntervalMin: Int): SamplesDay? {
        if (answer == null || answer.noData) return null
        val values = (answer.merged["values"] as? List<*>).orEmpty().mapNotNull { whole(it) }
        if (values.none { it > 0 }) return null
        val interval = whole(answer.byKind["header"]?.firstOrNull()?.get("interval"))?.takeIf { it > 0 } ?: defaultIntervalMin
        return SamplesDay(dayOffset, values, interval)
    }

    override suspend fun spo2History(days: Int): List<Spo2Day> {
        val d = ask(Spec.SPO2_HISTORY, emptyMap(), historyMs).decoded
        val out = ArrayList<Spo2Day>()
        for (raw in d.fields["blocks"] as? List<*> ?: return out) {
            val block = raw as? Map<*, *> ?: continue
            val offset = whole(block["days_ago"]) ?: continue
            if (offset >= days || out.any { it.dayOffset == offset }) continue
            // the spec has the order of each hourly pair in dispute (min first or max first), so both
            // numbers of every hour are pooled: the day's lowest and highest cannot be swapped by it
            val seen = ArrayList<Int>()
            for (h in block["hours"] as? List<*> ?: emptyList<Any?>()) {
                val hour = h as? Map<*, *> ?: continue
                whole(hour["min"])?.takeIf { it > 0 }?.let { seen += it }
                whole(hour["max"])?.takeIf { it > 0 }?.let { seen += it }
            }
            if (seen.isNotEmpty()) out += Spo2Day(offset, seen.min(), seen.max())
        }
        return out.sortedBy { it.dayOffset }
    }

    override suspend fun temperatureHistory(days: Int): List<TemperatureDay> = walk(days) { offset ->
        val d = ask(Spec.TEMPERATURE_HISTORY, mapOf("day_offset" to offset), historyMs).decoded
        (d.fields["samples"] as? ByteArray)?.let { TemperatureDecode.day(offset, it) }
    }

    /** the phone's local midnight of a day, written as if it were UTC: the spec's rule for `day_start`. */
    private fun dayStart(dayOffset: Int): Long =
        LocalDate.from(now()).minusDays(dayOffset.toLong()).atStartOfDay().toEpochSecond(ZoneOffset.UTC)

    /**
     * one request per day, newest first, days with nothing left out. unlike [history], a failure with
     * nothing read yet is thrown, so the screen can say the read failed instead of showing an empty list;
     * after some days came, a failure keeps them.
     */
    private suspend fun <T> walk(days: Int, one: suspend (Int) -> T?): List<T> {
        val out = ArrayList<T>()
        var failure: Exception? = null
        var any = false
        for (offset in 0 until days.coerceIn(0, MAX_HISTORY_DAYS)) {
            try {
                one(offset)?.let { out.add(it) }
                any = true
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                log("history stopped at day $offset: ${e.message}")
                failure = e
                break
            }
        }
        if (failure != null && !any) throw failure
        return out
    }

    override suspend fun stepsHistory(days: Int): List<DayValue> = history(days) { offset ->
        val answer = ask(Spec.STEPS_HISTORY, mapOf("day_offset" to offset), historyMs).assembled
        if (answer == null || answer.noData) {
            null
        } else {
            answer.byKind[Spec.STEPS_SLOT].orEmpty().sumOf { whole(it["steps"]) ?: 0 }
        }
    }

    override suspend fun heartRateHistory(days: Int): List<DayValue> = history(days) { offset ->
        // the spec's day_start: local time written as if it were UTC (see the field's notes)
        val answer = ask(Spec.HEART_RATE_HISTORY, mapOf("day_start" to dayStart(offset)), historyMs).assembled
        if (answer == null || answer.noData) {
            null
        } else {
            val samples = (answer.merged["values"] as? List<*>).orEmpty().mapNotNull { whole(it) }.filter { it > 0 }
            if (samples.isEmpty()) null else Math.round(samples.average()).toInt()
        }
    }

    /** one request per day, newest first; days with nothing are left out; a timeout stops the walk and keeps what came. */
    private suspend fun history(days: Int, one: suspend (Int) -> Int?): List<DayValue> {
        val out = ArrayList<DayValue>()
        for (offset in 0 until days.coerceIn(0, MAX_HISTORY_DAYS)) {
            val value = try {
                one(offset)
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                log("history stopped at day $offset: ${e.message}")
                break
            }
            if (value != null) out.add(DayValue(offset, value))
        }
        return out
    }

    // --- sending and waiting

    private fun writeOf(command: String, fields: Map<String, Any?>): Pair<UUID, ByteArray> {
        val characteristic = codec.writeCharacteristic(codec.framingOf(command))
        return UUID.fromString(characteristic.uuid) to codec.encodeRequest(command, fields)
    }

    /** writes a request that has no answer to wait for (or a stream). */
    private suspend fun send(command: String, fields: Map<String, Any?> = emptyMap()) {
        val (characteristic, bytes) = writeOf(command, fields)
        gate.withLock { link.write(characteristic, bytes, true) }
    }

    /** writes a request and waits for its answer: one packet, or all packets of a multi-packet answer. */
    private suspend fun ask(command: String, fields: Map<String, Any?>, timeoutMs: Long): Answer {
        val (characteristic, bytes) = writeOf(command, fields)
        return gate.withLock {
            val framing = codec.framingOf(command).name
            val multi = codec.command(command).response?.multiPacket != null
            val waiting = Pending(command, if (multi) codec.assembler(command, framing) else null)
            pending = waiting
            try {
                link.write(characteristic, bytes, true)
                withTimeoutOrNull(timeoutMs) { waiting.result.await() } ?: run {
                    reassemblers.clear() // half a message may be held back
                    throw LinkException("no answer to $command within $timeoutMs ms")
                }
            } finally {
                pending = null
            }
        }
    }

    // --- notifications

    private fun onNotify(characteristic: UUID, bytes: ByteArray) {
        val ch = codec.charByUuid(characteristic.toString()) ?: return
        val framing = codec.framingForNotify(ch.ref) ?: return
        val messages = if (framing is LengthPrefixedFraming) {
            reassemblers.getOrPut(framing.name) { codec.reassembler(framing.name) }.feed(bytes)
        } else {
            listOf(bytes)
        }
        for (message in messages) onMessage(message, framing.name)
    }

    private fun onMessage(raw: ByteArray, framing: String) {
        val flagged = codec.errorAnswer(raw, framing)
        if (flagged != null) {
            // not decoded: the spec's error flag is set on the command byte
            log("error answer to ${flagged.command ?: "command id ${flagged.id}"}")
            onErrorAnswer(flagged.command)
            return
        }
        val decoded = try {
            codec.decode(raw, Direction.RESPONSE, framing)
        } catch (e: CodecError) {
            log("ignored a packet that does not decode: ${e.message}")
            return
        }
        apply(decoded)
        val waiting = pending
        if (waiting != null && waiting.command == decoded.command) waiting.offer(raw, decoded)
    }

    /** what one decoded packet says about the device. */
    private fun apply(d: Decoded) {
        val f = d.fields
        val isBattery = d.command == Spec.BATTERY || (d.command == Spec.REPORT && d.kind == Spec.REPORT_BATTERY)
        if (isBattery) {
            val level = whole(f["level"]) ?: return
            _readings.update { it.copy(battery = level, charging = f["charging"] == true) }
        } else if (d.command == Spec.LIVE_START) {
            val value = whole(f["value"])
            val notWorn = f["error_code"] == Spec.NOT_WORN
            val usable = !notWorn && value != null && value > 0
            when (f["data_type"]) {
                Spec.HEART_RATE -> _readings.update {
                    if (usable) it.copy(heartRate = value, updatedAtMs = clock(), notWorn = false) else it.copy(heartRate = null, notWorn = notWorn)
                }
                Spec.SPO2 -> if (usable) _readings.update { it.copy(spo2 = value) }
                Spec.HRV -> if (usable) _readings.update { it.copy(hrv = value) }
            }
        } else if (d.command == Spec.SET_TIME) {
            // full paths, as the SDK writes Measure.supportFlag: set_time.<field> for a bool field
            // that is true, set_time.<field>.<bit name> for each set bit of a flags byte
            val set = HashSet<String>()
            for ((name, value) in f) {
                if (value == true) set += "${Spec.SET_TIME}.$name"
                if (value is List<*>) value.forEach { if (it is String) set += "${Spec.SET_TIME}.$name.$it" }
            }
            _support.value = set
        } else if (d.command == Spec.REPORT && d.kind == Spec.REPORT_ACTIVITY) {
            _readings.update { it.copy(steps = whole(f["steps"]) ?: it.steps, distanceM = whole(f["distance"]) ?: it.distanceM) }
        }
    }

    private fun whole(v: Any?): Int? = (v as? Number)?.toInt()

    companion object {
        private const val STOP_MS = 1_000L

        /** the minutes between values the specs name for these logs, used when an answer's header does not say. */
        private const val DEFAULT_HR_INTERVAL_MIN = 5
        private const val DEFAULT_HRV_INTERVAL_MIN = 30

        /** the spec allows the last 30 days for the steps history. */
        private const val MAX_HISTORY_DAYS = 30
    }
}
