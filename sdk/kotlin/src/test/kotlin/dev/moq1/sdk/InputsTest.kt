package dev.moq1.sdk

import dev.moq1.sdk.analytics.Inputs
import dev.moq1.sdk.analytics.ScoreProfile
import dev.moq1.sdk.analytics.Scores
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Test

/** The cases of the python reference (twin/analytics/from_history.py and tests/test_scores.py). */
class InputsTest {
    @Test
    fun restingHrTakesTheThreeLowestNightValues() {
        val values = listOf(0, 60, 52, 50, 70, 51) + List(300) { 90 }
        assertEquals(51.0, Inputs.restingHr(values)!!, 1e-9)
    }

    @Test
    fun restingHrIgnoresValuesAfterSevenInTheMorning() {
        // 7 h at 5 min is 84 slots: a low value in slot 84 is daytime and not counted
        val values = List(84) { 70 } + listOf(40) + List(100) { 90 }
        assertEquals(70.0, Inputs.restingHr(values)!!, 1e-9)
    }

    @Test
    fun restingHrWithFewerThanThreeValuesUsesWhatThereIs() {
        assertEquals(55.0, Inputs.restingHr(listOf(0, 50, 0, 60))!!, 1e-9)
    }

    @Test
    fun restingHrIsNullWithoutReadings() {
        assertNull(Inputs.restingHr(emptyList()))
        assertNull(Inputs.restingHr(List(288) { 0 }))
    }

    @Test
    fun nightHrvIsTheMeanOfTheNonZeroNightValues() {
        // 14 slots of 30 min fit in 00:00-07:00; zeros are no reading
        val values = listOf(0, 40, 50, 0, 60) + List(9) { 0 } + List(34) { 100 }
        assertEquals(50.0, Inputs.nightHrv(values)!!, 1e-9)
    }

    @Test
    fun nightHrvStopsAtSevenInTheMorning() {
        val values = List(14) { 30 } + List(34) { 90 }
        assertEquals(30.0, Inputs.nightHrv(values)!!, 1e-9)
    }

    @Test
    fun nightHrvIsNullWithoutReadings() {
        assertNull(Inputs.nightHrv(emptyList()))
        assertNull(Inputs.nightHrv(List(48) { 0 }))
    }

    @Test
    fun nightHrvHonoursTheSlotLength() {
        // 60 min slots: 7 values in the night
        val values = List(7) { 20 } + List(17) { 80 }
        assertEquals(20.0, Inputs.nightHrv(values, slotMinutes = 60)!!, 1e-9)
    }

    @Test
    fun sleepInputSumsMinutesPerStage() {
        val s = Inputs.sleepInput(listOf("light" to 100, "deep" to 60, "light" to 80, "rem" to 50, "awake" to 20, "awake" to 5))!!
        assertEquals(60.0, s.deepMin, 0.0)
        assertEquals(180.0, s.lightMin, 0.0)
        assertEquals(50.0, s.remMin, 0.0)
        assertEquals(25.0, s.awakeMin, 0.0)
    }

    @Test
    fun sleepInputIgnoresUnknownStages() {
        val s = Inputs.sleepInput(listOf("deep" to 30, "nap" to 500))!!
        assertEquals(30.0, s.deepMin, 0.0)
        assertEquals(0.0, s.lightMin, 0.0)
    }

    @Test
    fun sleepInputIsNullWhenNothingWasAsleep() {
        assertNull(Inputs.sleepInput(emptyList()))
        assertNull(Inputs.sleepInput(listOf("awake" to 90)))
    }

    @Test
    fun dayInputCarriesTheWholeHeartRateLog() {
        val hr = List(288) { if (it < 84) 55 else 80 }
        val day = Inputs.dayInput("2026-12-12", listOf("deep" to 90, "light" to 240, "rem" to 90, "awake" to 20), List(48) { 45 }, hr)
        assertEquals("2026-12-12", day.date)
        assertEquals(hr, day.hr)
        assertEquals(5.0, day.hrIntervalMin!!, 0.0)
        assertEquals(55.0, day.restingHr!!, 1e-9)
        assertEquals(45.0, day.nightHrv!!, 1e-9)
        assertNotNull(day.sleep)
    }

    @Test
    fun dayInputWithoutANightHasNoSleep() {
        val day = Inputs.dayInput("2026-12-12", null, emptyList(), emptyList())
        assertNull(day.sleep)
        assertNull(day.nightHrv)
        assertNull(day.restingHr)
    }

    @Test
    fun theInputsFeedTheScores() {
        val days = (1..5).map { d ->
            Inputs.dayInput(
                "2026-12-0$d",
                listOf("deep" to 80, "light" to 250, "rem" to 90, "awake" to 20),
                List(48) { 40 + d },
                List(288) { if (it < 84) 55 else 75 },
            )
        }
        val today = Scores.daily(days, ScoreProfile(age = 30.0, sex = "other", hrMax = null, restingHr = null, sleepNeedMin = 480.0))
        assertNotNull(today.rest.value)
        assertNotNull(today.recovery.value)
        assertNotNull(today.effort.value)
    }
}
