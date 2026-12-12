package dev.moq1.whitelabel.today

import dev.moq1.sdk.analytics.DailyScores
import dev.moq1.sdk.analytics.Inputs
import dev.moq1.sdk.analytics.ScoreProfile
import dev.moq1.sdk.analytics.Scores
import dev.moq1.whitelabel.device.ActivityDay
import dev.moq1.whitelabel.device.ActivityMath
import dev.moq1.whitelabel.device.SamplesDay
import dev.moq1.whitelabel.device.SleepSummary
import dev.moq1.whitelabel.device.Spo2Day
import dev.moq1.whitelabel.device.TemperatureDay
import java.time.LocalDate

/** where a card's read stands. a failed read says so on its card and never touches the others. */
enum class LoadStatus { IDLE, LOADING, DONE, FAILED }

data class CardLoad(val status: LoadStatus = LoadStatus.IDLE, val failure: String? = null)

/** what the history reads brought in, per day (offset 0 is today, or last night for sleep). */
data class TodayData(
    val activity: List<ActivityDay> = emptyList(),
    val nights: List<SleepSummary> = emptyList(),
    val heart: List<SamplesDay> = emptyList(),
    val hrv: List<SamplesDay> = emptyList(),
    val spo2: List<Spo2Day> = emptyList(),
    val temperature: List<TemperatureDay> = emptyList(),
) {
    val isEmpty: Boolean get() = activity.isEmpty() && nights.isEmpty() && heart.isEmpty() && hrv.isEmpty() && spo2.isEmpty() && temperature.isEmpty()
}

/** the today screen's data: what was read, how each card's read went, and the scores made from it. */
data class TodayUi(
    val data: TodayData = TodayData(),
    val loads: Map<CardId, CardLoad> = emptyMap(),
    /** null until something was read. */
    val scores: DailyScores? = null,
    /** a read has been started on this connection (by itself on the twin, by the button on a real device). */
    val requested: Boolean = false,
    val reading: Boolean = false,
) {
    fun load(card: CardId): CardLoad = loads[card] ?: CardLoad()
}

object TodayLogic {
    const val DAYS = 7

    /** the seven days oldest first, as offsets (6 is six days ago, 0 is today). */
    val OFFSETS: List<Int> = (DAYS - 1 downTo 0).toList()

    /** one value per day of the week, oldest first; null for a day without one. */
    fun week(value: (Int) -> Double?): List<Double?> = OFFSETS.map(value)

    fun stepsWeek(data: TodayData): List<Double?> = week { o -> data.activity.firstOrNull { it.dayOffset == o }?.steps?.toDouble() }

    fun sleepWeek(data: TodayData): List<Double?> = week { o -> data.nights.firstOrNull { it.dayOffset == o }?.totalMin?.toDouble() }

    /** resting heart rate per day: the mean of the 3 lowest night readings, as the scores use it. */
    fun restingHr(day: SamplesDay): Double? = Inputs.restingHr(day.values, day.intervalMin)

    fun restingWeek(data: TodayData): List<Double?> = week { o -> data.heart.firstOrNull { it.dayOffset == o }?.let(::restingHr) }

    fun spo2Week(data: TodayData): List<Double?> = week { o -> data.spo2.firstOrNull { it.dayOffset == o }?.low?.toDouble() }

    fun temperatureWeek(data: TodayData): List<Double?> = week { o -> data.temperature.firstOrNull { it.dayOffset == o }?.meanC }

    fun exerciseMinutes(day: ActivityDay): Int = ActivityMath.exerciseMinutes(day.slotSteps)

    /**
     * the scores of today, made by the SDK's own rules from the days read. a day with nothing read still
     * counts as today so a missing input says "not possible from this data" instead of showing nothing.
     * [maxHr] is the app's assumed maximum heart rate: the app does not ask for an age.
     */
    fun scores(data: TodayData, goals: Goals, maxHr: Int, today: LocalDate): DailyScores? {
        if (data.isEmpty) return null
        val days = OFFSETS.mapNotNull { o ->
            val night = data.nights.firstOrNull { it.dayOffset == o }
            val hr = data.heart.firstOrNull { it.dayOffset == o }
            val hrv = data.hrv.firstOrNull { it.dayOffset == o }
            if (o != 0 && night == null && hr == null && hrv == null) return@mapNotNull null
            Inputs.dayInput(
                date = today.minusDays(o.toLong()).toString(),
                sleepStages = night?.let { stagesOf(it) },
                hrvValues = hrv?.values.orEmpty(),
                hrValues = hr?.values.orEmpty(),
                hrIntervalMin = hr?.intervalMin ?: Inputs.HR_SLOT_MINUTES,
            )
        }
        val profile = ScoreProfile(age = null, sex = "other", hrMax = maxHr.toDouble(), restingHr = null, sleepNeedMin = goals.sleepMin.toDouble())
        return Scores.daily(days, profile)
    }

    fun stagesOf(night: SleepSummary): List<Pair<String, Int>> =
        listOf("deep" to night.deepMin, "light" to night.lightMin, "rem" to night.remMin, "awake" to night.awakeMin)
}

/** the drawing maths of a small trend line, kept apart from the canvas so it can be tested. */
object Sparkline {
    /**
     * heights from 0 (low) to 1 (high) for each value, null where there is no value. a flat series
     * sits in the middle instead of at the floor, so it does not look like a drop.
     */
    fun normalize(values: List<Double?>): List<Float?> {
        val present = values.filterNotNull()
        if (present.isEmpty()) return values.map { null }
        val lo = present.min()
        val hi = present.max()
        return values.map { v ->
            when {
                v == null -> null
                hi - lo < 1e-9 -> 0.5f
                else -> ((v - lo) / (hi - lo)).toFloat()
            }
        }
    }

    /** true when at least two days have a value: only then is there a line to draw. */
    fun hasLine(values: List<Double?>): Boolean = values.count { it != null } >= 2
}
