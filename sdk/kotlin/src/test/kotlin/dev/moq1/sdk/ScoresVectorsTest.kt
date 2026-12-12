// The daily scores port must give the same answers as the python reference: this runs the golden
// vectors in sdk/vectors/scores.json (never edited by hand, written by `moq1 sdk`).
package dev.moq1.sdk

import dev.moq1.sdk.analytics.DailyScores
import dev.moq1.sdk.analytics.DayInput
import dev.moq1.sdk.analytics.ScoreProfile
import dev.moq1.sdk.analytics.ScoreResult
import dev.moq1.sdk.analytics.ScoreStrings
import dev.moq1.sdk.analytics.Scores
import dev.moq1.sdk.analytics.SleepInput
import java.io.File
import kotlin.math.abs
import kotlin.math.max
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ScoresVectorsTest {
    private val root: JsonObject =
        Json.parseToJsonElement(File("../vectors/scores.json").readText()) as JsonObject

    private class Case(val name: String, val profile: ScoreProfile, val days: List<DayInput>, val expected: List<JsonObject>)

    private fun JsonElement?.dbl(): Double? = if (this == null || this is JsonNull) null else (this as JsonPrimitive).content.toDouble()

    private fun JsonElement?.text(): String? = if (this == null || this is JsonNull) null else (this as JsonPrimitive).content

    private fun parseProfile(o: JsonObject) =
        ScoreProfile(o["age"].dbl(), o["sex"].text(), o["hr_max"].dbl(), o["resting_hr"].dbl(), o["sleep_need_min"].dbl())

    private fun parseDay(o: JsonObject): DayInput {
        val s = o["sleep"]
        val sleep =
            if (s == null || s is JsonNull) {
                null
            } else {
                val so = s as JsonObject
                SleepInput(so["deep_min"].dbl()!!, so["light_min"].dbl()!!, so["rem_min"].dbl()!!, so["awake_min"].dbl()!!)
            }
        val hr = (o["hr"] as? JsonArray)?.map { (it as JsonPrimitive).content.toInt() } ?: emptyList()
        return DayInput(o["date"].text()!!, sleep, o["night_hrv"].dbl(), o["resting_hr"].dbl(), hr, o["hr_interval_min"].dbl())
    }

    private val cases: List<Case> =
        (root["cases"] as JsonArray).map { c ->
            val o = c as JsonObject
            Case(
                o["name"].text()!!,
                parseProfile(o["profile"] as JsonObject),
                (o["days"] as JsonArray).map { parseDay(it as JsonObject) },
                (o["expected"] as JsonArray).map { it as JsonObject },
            )
        }

    private fun case(name: String): Case = cases.first { it.name == name }

    private fun near(label: String, expected: Double, actual: Double) {
        val tol = 1e-9 * max(1.0, abs(expected))
        assertTrue("$label: expected $expected, got $actual", abs(expected - actual) <= tol)
    }

    private fun compare(label: String, exp: JsonObject, got: ScoreResult) {
        assertEquals("$label score", exp["score"].text(), got.score)
        assertEquals("$label value", exp["value"].dbl()?.toInt(), got.value)
        assertEquals("$label tier", exp["tier"].text(), got.tier)
        assertEquals("$label baseline_days", exp["baseline_days"].dbl()!!.toInt(), got.baselineDays)
        assertEquals("$label not_possible", exp["not_possible"].text(), got.notPossible)
        assertEquals("$label missing", (exp["missing"] as JsonArray).map { (it as JsonPrimitive).content }, got.missing)
        val parts = exp["parts"] as JsonObject
        assertEquals("$label parts keys (in order)", parts.keys.toList(), got.parts.keys.toList())
        for ((k, v) in parts) near("$label part $k", v.dbl()!!, got.parts.getValue(k))
    }

    @Test
    fun everyCaseEveryDayMatchesTheReference() {
        assertTrue(cases.isNotEmpty())
        for (c in cases) {
            assertEquals(c.name, c.days.size, c.expected.size)
            for (i in c.days.indices) {
                val got = Scores.daily(c.days, c.profile, i)
                val exp = c.expected[i]
                val label = "${c.name} day $i"
                assertEquals("$label date", exp["date"].text(), got.date)
                compare("$label recovery", exp["recovery"] as JsonObject, got.recovery)
                compare("$label effort", exp["effort"] as JsonObject, got.effort)
                compare("$label rest", exp["rest"] as JsonObject, got.rest)
            }
        }
    }

    @Test
    fun dailyDefaultsToTheLastDay() {
        val c = case("baseline weeks")
        assertEquals(Scores.daily(c.days, c.profile, c.days.lastIndex), Scores.daily(c.days, c.profile))
    }

    @Test
    fun roundHalfUpPairs() {
        val pairs = root["round_half_up"] as JsonArray
        assertTrue(pairs.isNotEmpty())
        for (p in pairs) {
            val a = p as JsonArray
            assertEquals("round ${a[0]}", a[1].dbl()!!.toInt(), Scores.roundHalfUp(a[0].dbl()!!))
        }
    }

    @Test
    fun hrMaxTanakaPairs() {
        val pairs = root["hr_max_tanaka"] as JsonArray
        assertTrue(pairs.isNotEmpty())
        for (p in pairs) {
            val a = p as JsonArray
            near("tanaka ${a[0]}", a[1].dbl()!!, Scores.hrMaxTanaka(a[0].dbl()!!))
        }
    }

    @Test
    fun stringsTableEqualsTheFile() {
        val strings = root["strings"] as JsonObject
        assertEquals(strings.keys.toList(), ScoreStrings.languages)
        assertEquals(strings.keys, ScoreStrings.table.keys)
        for ((lang, o) in strings) {
            val want = (o as JsonObject).mapValues { (it.value as JsonPrimitive).content }
            assertEquals(lang, want, ScoreStrings.table.getValue(lang))
        }
        assertEquals("recovery", ScoreStrings.get("xx", "recovery"))
        assertEquals("recuperação", ScoreStrings.get("pt-BR", "recovery"))
    }

    // pre-registered behaviour, from each case's `expect` list

    private fun all(c: Case): List<DailyScores> = c.days.indices.map { Scores.daily(c.days, c.profile, it) }

    @Test
    fun dayOneRecoveryIsNotPossibleWithoutBaseline() {
        val first = all(case("baseline weeks")).first()
        assertNull(first.recovery.value)
        assertEquals("no_baseline", first.recovery.notPossible)
        assertEquals(0, first.recovery.baselineDays)
    }

    @Test
    fun tierThresholds() {
        assertEquals("calibrating", Scores.tier(0))
        assertEquals("calibrating", Scores.tier(2))
        assertEquals("building", Scores.tier(3))
        assertEquals("building", Scores.tier(13))
        assertEquals("solid", Scores.tier(14))
        val days = all(case("baseline weeks"))
        assertEquals("calibrating", days[2].recovery.tier)
        assertEquals("building", days[3].recovery.tier)
        assertEquals("solid", days[14].recovery.tier)
        for (d in days.drop(1)) {
            assertTrue(d.rest.value != null)
            assertTrue(d.effort.value != null)
        }
    }

    @Test
    fun hardDayThenBadNight() {
        val days = all(case("hard day then a bad night"))
        val efforts = days.map { it.effort.value!! }
        val hard = efforts.indices.maxByOrNull { efforts[it] }!!
        for (i in efforts.indices) if (i != hard) assertTrue("day $i", efforts[hard] > efforts[i])
        val last = days.last()
        for (d in days.dropLast(1)) {
            val rec = d.recovery.value
            if (rec != null) assertTrue(last.recovery.value!! < rec)
            assertTrue(last.rest.value!! < d.rest.value!!)
        }
    }

    @Test
    fun missingInputsGiveReasonsNotNumbers() {
        val noSleep = all(case("no sleep recorded")).last()
        assertNull(noSleep.rest.value)
        assertEquals("no_sleep", noSleep.rest.notPossible)
        assertTrue(noSleep.recovery.value != null)
        assertEquals("no_hrv", all(case("no HRV")).last().recovery.notPossible)
        val noRhr = all(case("no resting HR")).last()
        assertTrue(noRhr.recovery.value != null)
        assertTrue("resting_hr" in noRhr.recovery.missing)
        assertEquals("no_heart_rate", all(case("no heart-rate readings")).last().effort.notPossible)
        assertEquals("no_age", all(case("female, no age and no HR max")).last().effort.notPossible)
    }

    @Test
    fun effortIsSolidFromDayOneWhenTheWearerSetsBothAnchors() {
        val first = all(case("wearer sets HR max and rest, male")).first()
        assertEquals("solid", first.effort.tier)
    }

    @Test
    fun baselineNeverExceedsTheWindow() {
        val days = all(case("longer than the baseline window"))
        assertTrue(days.all { it.recovery.baselineDays <= Scores.BASELINE_WINDOW })
        assertTrue(days.all { it.effort.baselineDays <= Scores.BASELINE_WINDOW })
        assertTrue(days.all { it.rest.baselineDays <= Scores.BASELINE_WINDOW })
        assertEquals(Scores.BASELINE_WINDOW, days.last().recovery.baselineDays)
    }
}
