// Three daily scores, each 0-100: recovery, effort and rest.
//
// Hand-written port of the python reference (twin/analytics/scores.py). The three languages must give
// the same numbers: the golden vectors in sdk/vectors/scores.json are written from the reference and
// this port runs them. Rules kept here: the same Double arithmetic in the same order, rounding by
// roundHalfUp (never Math.round), a missing input gives a null value with a notPossible reason.
//
// Every score is an approximation built from published methods: an estimate, not a clinical or medical
// measure. It does not diagnose, treat or prevent any condition.
package dev.moq1.sdk.analytics

import kotlin.math.exp
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.sqrt

/** The night that ended on a day, in minutes per stage. */
data class SleepInput(val deepMin: Double, val lightMin: Double, val remMin: Double, val awakeMin: Double)

/** One day, oldest first in a list. `hr` holds the heart-rate samples (0 = no reading). */
data class DayInput(
    val date: String,
    val sleep: SleepInput?,
    val nightHrv: Double?,
    val restingHr: Double?,
    val hr: List<Int>,
    val hrIntervalMin: Double?,
)

/** What the wearer told us. A null or 0 value counts as not given. */
data class ScoreProfile(
    val age: Double?,
    val sex: String?,
    val hrMax: Double?,
    val restingHr: Double?,
    val sleepNeedMin: Double?,
)

/** One score. `parts` keeps insertion order, keys exactly as in the reference. */
data class ScoreResult(
    val score: String,
    val value: Int?,
    val tier: String?,
    val baselineDays: Int,
    val notPossible: String?,
    val missing: List<String>,
    val parts: LinkedHashMap<String, Double>,
)

data class DailyScores(val date: String, val recovery: ScoreResult, val effort: ScoreResult, val rest: ScoreResult)

object Scores {
    const val BASELINE_WINDOW = 28
    const val TIER_BUILDING = 3
    const val TIER_SOLID = 14

    /** 8 h, inside the 7-9 h adults are advised (Hirshkowitz et al., 2015, Sleep Health). */
    const val DEFAULT_SLEEP_NEED_MIN = 480
    const val HRV_SD_FLOOR = 0.05
    const val RHR_SD_FLOOR = 1.0

    /** TRIMP that gives an effort of 50 (a MOQ1 choice). */
    const val EFFORT_HALF = 150.0
    const val NOT_POSSIBLE = "not possible from this data"

    /** The one rounding rule of every port: halves go up (2.5 -> 3). */
    fun roundHalfUp(x: Double): Int = floor(x + 0.5).toInt()

    private fun clamp(x: Double, lo: Double, hi: Double): Double = if (x < lo) lo else if (x > hi) hi else x

    // python treats null and 0 as missing
    private fun present(x: Double?): Boolean = x != null && x != 0.0

    private fun mean(xs: List<Double>): Double {
        var total = 0.0
        for (x in xs) total += x
        return total / xs.size
    }

    /** Sample standard deviation (n - 1); 0 for fewer than two values. */
    private fun sampleSd(xs: List<Double>): Double {
        if (xs.size < 2) return 0.0
        val m = mean(xs)
        var acc = 0.0
        for (x in xs) acc += (x - m) * (x - m)
        return sqrt(acc / (xs.size - 1))
    }

    private fun median(xs: List<Double>): Double {
        val s = xs.sorted()
        val n = s.size
        val mid = n / 2
        return if (n % 2 == 1) s[mid] else (s[mid - 1] + s[mid]) / 2.0
    }

    /** Confidence tier from how many days of baseline exist. */
    fun tier(baselineDays: Int): String =
        if (baselineDays >= TIER_SOLID) "solid" else if (baselineDays >= TIER_BUILDING) "building" else "calibrating"

    private fun result(
        score: String,
        value: Double?,
        tierName: String?,
        baselineDays: Int,
        reason: String?,
        missing: List<String>,
        parts: LinkedHashMap<String, Double>,
    ): ScoreResult =
        ScoreResult(
            score,
            if (value == null) null else roundHalfUp(clamp(value, 0.0, 100.0)),
            if (value != null) tierName else null,
            baselineDays,
            reason,
            missing,
            parts,
        )

    private fun notPossible(score: String, baselineDays: Int, reason: String, missing: List<String>): ScoreResult =
        result(score, null, null, baselineDays, reason, missing, LinkedHashMap())

    /** The days before `index`, at most [BASELINE_WINDOW] of them, oldest first. */
    private fun baseline(days: List<DayInput>, index: Int): List<DayInput> =
        days.subList(maxOf(0, index - BASELINE_WINDOW), index)

    /**
     * How restorative the night was, 0-100, from the device's own sleep stages. An estimate, not medical.
     *
     * - duration against need: adults are advised 7-9 h (Hirshkowitz et al., 2015, Sleep Health 1:40).
     * - efficiency (time asleep / time in bed): 85 % or more is good sleep quality (Ohayon et al., 2017,
     *   Sleep Health 3:6); here 65 % maps to 0 and 85 % or more to 100.
     * - deep share: deep (N3) sleep is about 15-25 % of a young adult's night (Ohayon et al., 2004,
     *   Sleep 27:1255); 15 % or more maps to 100.
     * - light share: 55 % or less maps to 100, 80 % or more to 0 (same source).
     * - awake time after sleep onset: 10 min or less maps to 100, 60 min or more to 0 (Ohayon et al., 2017
     *   count 20 min or less as good; the slope is a MOQ1 choice).
     *
     * The weights (40/20/15/10/15) are a MOQ1 choice, not a validated model.
     */
    fun rest(day: DayInput, baseline: List<DayInput>, profile: ScoreProfile): ScoreResult {
        val baselineDays = baseline.count { it.sleep != null }
        val sleep = day.sleep ?: return notPossible("rest", baselineDays, "no_sleep", listOf("sleep"))
        val deep = sleep.deepMin
        val light = sleep.lightMin
        val rem = sleep.remMin
        val awake = sleep.awakeMin
        val asleep = deep + light + rem
        if (asleep <= 0) return notPossible("rest", baselineDays, "no_sleep", listOf("sleep"))
        val need = if (present(profile.sleepNeedMin)) profile.sleepNeedMin!! else DEFAULT_SLEEP_NEED_MIN.toDouble()
        val duration = clamp(asleep / need, 0.0, 1.0) * 100.0
        val efficiencyRatio = asleep / (asleep + awake)
        val efficiency = clamp((efficiencyRatio - 0.65) / 0.20, 0.0, 1.0) * 100.0
        val deepShare = deep / asleep
        val deepPart = clamp(deepShare / 0.15, 0.0, 1.0) * 100.0
        val lightShare = light / asleep
        val lightPart = clamp((0.80 - lightShare) / 0.25, 0.0, 1.0) * 100.0
        val awakePart = clamp(1.0 - (awake - 10.0) / 50.0, 0.0, 1.0) * 100.0
        val value = 0.40 * duration + 0.20 * efficiency + 0.15 * deepPart + 0.10 * lightPart + 0.15 * awakePart
        val parts = LinkedHashMap<String, Double>()
        parts["asleep_min"] = asleep
        parts["need_min"] = need
        parts["duration"] = duration
        parts["efficiency_ratio"] = efficiencyRatio
        parts["efficiency"] = efficiency
        parts["deep_share"] = deepShare
        parts["deep"] = deepPart
        parts["light_share"] = lightShare
        parts["light"] = lightPart
        parts["awake"] = awakePart
        return result("rest", value, tier(baselineDays), baselineDays, null, emptyList(), parts)
    }

    /**
     * How recovered the body looks this morning, 0-100, against the wearer's own baseline. An estimate,
     * not medical.
     *
     * - HRV: the night's device HRV, log-transformed and compared with the mean and spread of the log
     *   values of the baseline nights (Plews et al., 2012, Eur J Appl Physiol 112:3729; Plews et al.,
     *   2013, Sports Med 43:773). The device gives its own HRV number, so this is a trend of that value,
     *   not a clinical HRV.
     * - resting HR above the wearer's own normal reads as less recovered (Buchheit, 2014, Front Physiol 5:73).
     * - sleep: the rest score of the same night, when there is one.
     *
     * z-scores become points around 65: 65 + 15 * z. HRV weighs 0.6, resting HR 0.4; the result is 70 %
     * body signals and 30 % rest. The weights are a MOQ1 choice, not a validated model.
     */
    fun recovery(day: DayInput, baseline: List<DayInput>, profile: ScoreProfile): ScoreResult {
        // an HRV of 0 or below is no reading (the log needs a positive value)
        val hrvBase = baseline.filter { present(it.nightHrv) && it.nightHrv!! > 0.0 }.map { it.nightHrv!! }
        val rhrBase = baseline.filter { present(it.restingHr) }.map { it.restingHr!! }
        val baselineDays = hrvBase.size
        val hrv = day.nightHrv
        if (!present(hrv) || hrv!! <= 0.0) return notPossible("recovery", baselineDays, "no_hrv", listOf("night_hrv"))
        if (hrvBase.isEmpty()) return notPossible("recovery", 0, "no_baseline", listOf("baseline"))
        val missing = ArrayList<String>()
        val logs = hrvBase.map { ln(it) }
        val hrvMean = mean(logs)
        val hrvSd = maxOf(sampleSd(logs), HRV_SD_FLOOR)
        val zHrv = (ln(hrv) - hrvMean) / hrvSd
        val parts = LinkedHashMap<String, Double>()
        parts["z_hrv"] = zHrv
        val rhr = day.restingHr
        val z: Double
        if (present(rhr) && rhrBase.isNotEmpty()) {
            val rhrMean = mean(rhrBase)
            val rhrSd = maxOf(sampleSd(rhrBase), RHR_SD_FLOOR)
            val zRhr = (rhr!! - rhrMean) / rhrSd
            parts["z_rhr"] = zRhr
            z = 0.6 * zHrv - 0.4 * zRhr
        } else {
            missing.add("resting_hr")
            z = zHrv
        }
        val body = clamp(65.0 + 15.0 * z, 0.0, 100.0)
        parts["body"] = body
        val rest = rest(day, baseline, profile)
        val value: Double
        if (rest.value != null) {
            parts["rest"] = rest.value.toDouble()
            value = 0.7 * body + 0.3 * rest.value.toDouble()
        } else {
            missing.add("sleep")
            value = body
        }
        return result("recovery", value, tier(baselineDays), baselineDays, null, missing, parts)
    }

    /**
     * Age-predicted maximal heart rate: 208 - 0.7 * age (Tanaka, Monahan, Seals, 2001, J Am Coll Cardiol
     * 37:153). A population estimate; a measured maximum always wins.
     */
    fun hrMaxTanaka(age: Double): Double = 208.0 - 0.7 * age

    /**
     * How hard the heart worked today, 0-100, from the day's heart-rate samples. An estimate, not medical.
     *
     * - intensity of a sample as a fraction of heart-rate reserve, (HR - rest) / (max - rest) (Karvonen,
     *   Kentala, Mustala, 1957, Ann. Med. Exp. Biol. Fenn. 35:307).
     * - HR max: the profile's value, else Tanaka's formula from the age ([hrMaxTanaka]).
     * - HR rest: the profile's value, else the median resting HR of today and the baseline days.
     * - load as Edwards' TRIMP: minutes in each band of %HR max (50-60 ... 90-100) weighted 1 to 5
     *   (Edwards, 1993, The Heart Rate Monitor Book). This is the number the score uses.
     * - Banister's TRIMP is reported alongside: minutes x %HRR x 0.64 e^(1.92 %HRR) for men and
     *   0.86 e^(1.67 %HRR) for women, the mean of both otherwise (Banister, 1991, Physiological Testing
     *   of the High-Performance Athlete).
     * - score = 100 x TRIMP / (TRIMP + 150): a saturating curve (a MOQ1 choice).
     *
     * Samples of 0 (no reading) are skipped.
     */
    fun effort(day: DayInput, baseline: List<DayInput>, profile: ScoreProfile): ScoreResult {
        val rhrBase = baseline.filter { present(it.restingHr) }.map { it.restingHr!! }
        val baselineDays = rhrBase.size
        val samples = day.hr.filter { it > 0 }.map { it.toDouble() }
        if (samples.isEmpty()) return notPossible("effort", baselineDays, "no_heart_rate", listOf("hr"))
        val hrMax: Double =
            if (present(profile.hrMax)) {
                profile.hrMax!!
            } else if (present(profile.age)) {
                hrMaxTanaka(profile.age!!)
            } else {
                return notPossible("effort", baselineDays, "no_age", listOf("age"))
            }
        val hrRest: Double
        if (present(profile.restingHr)) {
            hrRest = profile.restingHr!!
        } else {
            val rests = ArrayList(rhrBase)
            if (present(day.restingHr)) rests.add(day.restingHr!!)
            if (rests.isEmpty()) return notPossible("effort", baselineDays, "no_resting_hr", listOf("resting_hr"))
            hrRest = median(rests)
        }
        if (hrMax <= hrRest) {
            return notPossible("effort", baselineDays, "no_heart_rate_reserve", listOf("hr_max"))
        }
        val interval = if (present(day.hrIntervalMin)) day.hrIntervalMin!! else 5.0
        var edwards = 0.0
        var banister = 0.0
        val zoneMin = doubleArrayOf(0.0, 0.0, 0.0, 0.0, 0.0)
        var peak = 0.0
        val sex = profile.sex?.takeIf { it.isNotEmpty() } ?: "other"
        for (hr in samples) {
            val hrr = clamp((hr - hrRest) / (hrMax - hrRest), 0.0, 1.0)
            if (hrr > peak) peak = hrr
            val pctMax = hr / hrMax
            var zone = if (pctMax >= 0.5) floor((pctMax - 0.5) * 10.0).toInt() else -1
            if (zone > 4) zone = 4
            if (zone >= 0) {
                zoneMin[zone] += interval
                edwards += interval * (zone + 1)
            }
            val male = 0.64 * exp(1.92 * hrr)
            val female = 0.86 * exp(1.67 * hrr)
            val weight = if (sex == "male") male else if (sex == "female") female else (male + female) / 2.0
            banister += interval * hrr * weight
        }
        val value = 100.0 * edwards / (edwards + EFFORT_HALF)
        val parts = LinkedHashMap<String, Double>()
        parts["hr_max"] = hrMax
        parts["hr_rest"] = hrRest
        parts["trimp_edwards"] = edwards
        parts["trimp_banister"] = banister
        parts["peak_hrr"] = peak
        parts["zone1_min"] = zoneMin[0]
        parts["zone2_min"] = zoneMin[1]
        parts["zone3_min"] = zoneMin[2]
        parts["zone4_min"] = zoneMin[3]
        parts["zone5_min"] = zoneMin[4]
        // both anchors given by the wearer: no baseline needed
        val tierName = if (present(profile.hrMax) && present(profile.restingHr)) "solid" else tier(baselineDays)
        val missing = if (present(profile.hrMax)) emptyList() else listOf("hr_max")
        return result("effort", value, tierName, baselineDays, null, missing, parts)
    }

    /** The three scores of `days[index]` (the last day by default), its baseline the days before. */
    fun daily(days: List<DayInput>, profile: ScoreProfile, index: Int = days.lastIndex): DailyScores {
        require(days.isNotEmpty()) { "no days" }
        val day = days[index]
        val base = baseline(days, index)
        return DailyScores(
            day.date,
            recovery(day, base, profile),
            effort(day, base, profile),
            rest(day, base, profile),
        )
    }
}
