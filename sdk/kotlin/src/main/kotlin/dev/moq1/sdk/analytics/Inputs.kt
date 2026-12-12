// From device history to the daily inputs of the scores (DayInput).
//
// Hand-written port of twin/analytics/from_history.py: the same rules, so an app that decodes the
// history answers builds the same inputs the twin does (docs/scores.md, "from history to inputs"):
//
// - sleep: the night that ended on that date, minutes per stage summed; awake spells are awakeMin.
// - night HRV: the mean of the non-zero HRV log values between 00:00 and 07:00 (every 30 min).
// - resting HR: the mean of the 3 lowest non-zero heart-rate log values between 00:00 and 07:00
//   (every 5 min). A simple, stated approximation of a resting heart rate.
// - hr: the whole heart-rate log of the day, 0 = no reading.
//
// These are approximations: our devices give a log value every few minutes, not beat-to-beat data.
package dev.moq1.sdk.analytics

object Inputs {
    /** The night window ends at 07:00, in minutes after midnight. */
    const val NIGHT_END_MIN = 7 * 60
    const val HR_SLOT_MINUTES = 5
    const val HRV_SLOT_MINUTES = 30

    /** Mean of the non-zero HRV values of the night; null when there are none. */
    fun nightHrv(values: List<Int>, slotMinutes: Int = HRV_SLOT_MINUTES): Double? {
        val night = values.take(NIGHT_END_MIN / slotMinutes).filter { it > 0 }
        return if (night.isEmpty()) null else night.sum().toDouble() / night.size
    }

    /** Mean of the 3 lowest non-zero heart-rate values of the night; null when there are none. */
    fun restingHr(values: List<Int>, slotMinutes: Int = HR_SLOT_MINUTES): Double? {
        val night = values.take(NIGHT_END_MIN / slotMinutes).filter { it > 0 }.sorted().take(3)
        return if (night.isEmpty()) null else night.sum().toDouble() / night.size
    }

    /**
     * Minutes per stage ("deep", "light", "rem", "awake"); other stage names are not counted. Null
     * when there is no sleep at all (deep + light + rem is 0).
     */
    fun sleepInput(stages: List<Pair<String, Int>>): SleepInput? {
        var deep = 0
        var light = 0
        var rem = 0
        var awake = 0
        for ((name, minutes) in stages) {
            when (name) {
                "deep" -> deep += minutes
                "light" -> light += minutes
                "rem" -> rem += minutes
                "awake" -> awake += minutes
            }
        }
        if (deep + light + rem <= 0) return null
        return SleepInput(deep.toDouble(), light.toDouble(), rem.toDouble(), awake.toDouble())
    }

    /**
     * One day for [Scores.daily]. [sleepStages] is null when the device has no night for that date;
     * [hrValues] is the whole day's log (0 = no reading), [hrIntervalMin] the minutes between its values.
     */
    fun dayInput(
        date: String,
        sleepStages: List<Pair<String, Int>>?,
        hrvValues: List<Int>,
        hrValues: List<Int>,
        hrIntervalMin: Int = HR_SLOT_MINUTES,
    ): DayInput =
        DayInput(
            date = date,
            sleep = sleepStages?.let { sleepInput(it) },
            nightHrv = nightHrv(hrvValues),
            restingHr = restingHr(hrValues, hrIntervalMin),
            hr = hrValues.toList(),
            hrIntervalMin = hrIntervalMin.toDouble(),
        )
}
