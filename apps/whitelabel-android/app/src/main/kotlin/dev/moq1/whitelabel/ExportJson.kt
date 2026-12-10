package dev.moq1.whitelabel

import dev.moq1.whitelabel.config.ResolvedConfig
import dev.moq1.whitelabel.device.DayValue
import dev.moq1.whitelabel.device.Readings
import dev.moq1.whitelabel.device.SleepSummary
import dev.moq1.whitelabel.device.Source
import org.json.JSONArray
import org.json.JSONObject

/** the readings as one JSON document for the share sheet. wellness values only, no accounts. */
object ExportJson {
    fun build(
        config: ResolvedConfig,
        source: Source?,
        readings: Readings,
        sleep: SleepSummary?,
        steps: List<DayValue>,
        heartRates: List<DayValue>,
        nowMs: Long,
    ): String {
        val out = JSONObject()
        out.put("schema", "moq1.readings.v1")
        out.put("exportedAtMs", nowMs)
        out.put("device", config.device)
        out.put("source", (source ?: Source.SIMULATED).name.lowercase())
        // values from the twin or the offline demo are made up; a real device's are unverified
        out.put("simulated", readings.simulated || source != Source.REAL_DEVICE)
        out.put("confidence", "below verified: to be checked on the real device")
        val live = JSONObject()
        readings.heartRate?.let { live.put("heartRateBpm", it) }
        readings.steps?.let { live.put("steps", it) }
        readings.distanceM?.let { live.put("distanceM", it) }
        readings.battery?.let { live.put("batteryPercent", it) }
        readings.spo2?.let { live.put("spo2Percent", it) }
        readings.hrv?.let { live.put("hrv", it) }
        out.put("live", live)
        if (sleep != null) {
            out.put(
                "sleepLastNight",
                JSONObject()
                    .put("dayOffset", sleep.dayOffset)
                    .put("totalMin", sleep.totalMin)
                    .put("deepMin", sleep.deepMin)
                    .put("lightMin", sleep.lightMin)
                    .put("remMin", sleep.remMin)
                    .put("awakeMin", sleep.awakeMin),
            )
        }
        out.put("stepsByDay", days(steps))
        out.put("heartRateByDay", days(heartRates))
        return out.toString(2)
    }

    private fun days(values: List<DayValue>): JSONArray =
        JSONArray().apply { values.forEach { put(JSONObject().put("dayOffset", it.dayOffset).put("value", it.value)) } }
}
