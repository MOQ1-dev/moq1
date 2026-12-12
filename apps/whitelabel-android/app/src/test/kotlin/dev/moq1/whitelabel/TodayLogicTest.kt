package dev.moq1.whitelabel

import dev.moq1.sdk.Measure
import dev.moq1.sdk.MeasureTags
import dev.moq1.whitelabel.config.DeviceCapabilities
import dev.moq1.whitelabel.device.ActivityMath
import dev.moq1.whitelabel.device.DemoValues
import dev.moq1.whitelabel.device.TemperatureDecode
import dev.moq1.whitelabel.today.Alert
import dev.moq1.whitelabel.today.AlertKind
import dev.moq1.whitelabel.today.AlertLogic
import dev.moq1.whitelabel.today.AlertSettings
import dev.moq1.whitelabel.today.AlertState
import dev.moq1.whitelabel.today.AppPrefs
import dev.moq1.whitelabel.today.CapabilityGroup
import dev.moq1.whitelabel.today.CapabilityGroups
import dev.moq1.whitelabel.today.CardId
import dev.moq1.whitelabel.today.CardOrder
import dev.moq1.whitelabel.today.GoalField
import dev.moq1.whitelabel.today.GoalLogic
import dev.moq1.whitelabel.today.Goals
import dev.moq1.whitelabel.today.MemoryStore
import dev.moq1.whitelabel.today.Sparkline
import dev.moq1.whitelabel.today.TodayData
import dev.moq1.whitelabel.today.TodayLogic
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate

class CardOrderTest {
    private fun caps(vararg ids: String, confidence: String = "vendor-doc") = DeviceCapabilities(ids.associateWith { true to confidence })

    @Test
    fun theDefaultOrderIsActivitySleepHeartWorkoutsTemperatureSpo2() {
        assertEquals(
            listOf(CardId.ACTIVITY, CardId.SLEEP, CardId.HEART, CardId.WORKOUTS, CardId.TEMPERATURE, CardId.SPO2),
            CardOrder.fromModules(emptyList()),
        )
    }

    @Test
    fun theStudiosModuleOrderDecidesTheCardOrder() {
        // hr first, then sleep, then steps: heart, sleep, activity, and the rest in the default order
        assertEquals(
            listOf(CardId.HEART, CardId.SLEEP, CardId.ACTIVITY, CardId.WORKOUTS, CardId.TEMPERATURE, CardId.SPO2),
            CardOrder.fromModules(listOf("hr", "sleep", "steps")),
        )
    }

    @Test
    fun modulesThatShareACardCountAtTheirFirstPlace() {
        assertEquals(
            listOf(CardId.SLEEP, CardId.ACTIVITY, CardId.WORKOUTS, CardId.HEART, CardId.TEMPERATURE, CardId.SPO2),
            CardOrder.fromModules(listOf("routine", "goals", "zones", "steps", "sleep", "minutes", "workouts", "hr")),
        )
    }

    @Test
    fun modulesWithNoCardAreIgnored() {
        assertEquals(CardOrder.fromModules(emptyList()), CardOrder.fromModules(listOf("alerts", "clients", "export", "checkin")))
    }

    @Test
    fun aSavedOrderIsKeptAndNewOrUnknownCardsAreHandled() {
        val default = CardOrder.fromModules(emptyList())
        assertEquals(default, CardOrder.merge(null, default))
        // a saved list that lacks cards: they follow in default order; unknown ids and repeats are dropped
        assertEquals(
            listOf(CardId.SPO2, CardId.HEART, CardId.ACTIVITY, CardId.SLEEP, CardId.WORKOUTS, CardId.TEMPERATURE),
            CardOrder.merge(listOf("spo2", "nonsense", "heart", "spo2"), default),
        )
        assertEquals(listOf(CardId.HEART, CardId.SLEEP), CardOrder.merge(listOf("heart", "sleep"), default).take(2))
        assertEquals(6, CardOrder.merge(listOf("heart"), default).size)
    }

    @Test
    fun movingACardChangesOnePlaceAndStopsAtTheEnds() {
        val order = CardOrder.fromModules(emptyList())
        assertEquals(CardId.SLEEP, CardOrder.move(order, CardId.SLEEP, -1)[0])
        assertEquals(CardId.HEART, CardOrder.move(order, CardId.SLEEP, 1)[1])
        assertEquals(order, CardOrder.move(order, CardId.ACTIVITY, -1))
        assertEquals(order, CardOrder.move(order, CardId.SPO2, 1))
    }

    @Test
    fun movingAmongTheVisibleCardsSkipsTheHiddenOnes() {
        val order = CardOrder.fromModules(emptyList()) // activity, sleep, heart, workouts, temperature, spo2
        val visible = listOf(CardId.ACTIVITY, CardId.SLEEP, CardId.HEART, CardId.SPO2) // workouts, temperature hidden
        val down = CardOrder.moveAmongVisible(order, visible, CardId.HEART, 1)
        // heart passes the hidden cards and lands after spo2: the visible order is activity, sleep, spo2, heart
        assertEquals(listOf(CardId.ACTIVITY, CardId.SLEEP, CardId.SPO2, CardId.HEART), down.filter { it in visible })
        assertEquals(order, CardOrder.moveAmongVisible(order, visible, CardId.ACTIVITY, -1))
        assertEquals(order, CardOrder.moveAmongVisible(order, visible, CardId.SPO2, 1))
    }

    @Test
    fun cardsAreShownByTheDevicesCapabilities() {
        val order = CardOrder.fromModules(emptyList())
        val band = caps("steps_history", "sleep_history", "heart_rate_history", "live_heart_rate", "spo2_history")
        val ring = caps("steps_history", "sleep_history", "heart_rate_history", "live_heart_rate", "spo2_history", "temperature")
        assertEquals(
            listOf(CardId.ACTIVITY, CardId.SLEEP, CardId.HEART, CardId.WORKOUTS, CardId.SPO2),
            CardOrder.visible(order, band, workoutsEnabled = true),
        )
        // temperature shows only on a device that has temperature
        assertFalse(CardId.TEMPERATURE in CardOrder.visible(order, band, true))
        assertTrue(CardId.TEMPERATURE in CardOrder.visible(order, ring, true))
        // the workouts card also needs the workouts feature
        assertFalse(CardId.WORKOUTS in CardOrder.visible(order, ring, workoutsEnabled = false))
    }

    @Test
    fun aCardIsVerifiedOnlyWhenEverythingItShowsIs() {
        assertTrue(CardOrder.verified(CardId.SLEEP, caps("sleep_history", confidence = "verified")))
        assertFalse(CardOrder.verified(CardId.SLEEP, caps("sleep_history", confidence = "vendor-doc")))
        assertFalse(CardOrder.verified(CardId.SLEEP, caps("steps_history", confidence = "verified")))
    }

    @Test
    fun theRealBandHasNoTemperatureCardAndTheRealRingHasOne() {
        val band = DeviceCapabilities.fromSdk("band-qc-01")
        val ring = DeviceCapabilities.fromSdk("ring-qc-01")
        val order = CardOrder.fromModules(emptyList())
        assertFalse(CardId.TEMPERATURE in CardOrder.visible(order, band, true))
        assertTrue(CardId.TEMPERATURE in CardOrder.visible(order, ring, true))
    }
}

class GoalsTest {
    @Test
    fun theDefaultsAreTheAppsOwn() {
        val d = Goals.DEFAULT
        assertEquals(listOf(8000, 5000, 400, 30, 480), listOf(d.steps, d.distanceM, d.calories, d.exerciseMin, d.sleepMin))
    }

    @Test
    fun aStepMovesByTheFieldsStepAndStaysInsideTheBounds() {
        assertEquals(8500, GoalLogic.step(Goals.DEFAULT, GoalField.STEPS, 1).steps)
        assertEquals(7500, GoalLogic.step(Goals.DEFAULT, GoalField.STEPS, -1).steps)
        var g = Goals.DEFAULT
        repeat(200) { g = GoalLogic.step(g, GoalField.STEPS, -1) }
        assertEquals(GoalField.STEPS.min, g.steps)
        repeat(200) { g = GoalLogic.step(g, GoalField.STEPS, 1) }
        assertEquals(GoalField.STEPS.max, g.steps)
        // every field is bounded
        for (f in GoalField.entries) {
            var x = Goals.DEFAULT
            repeat(1000) { x = GoalLogic.step(x, f, 1) }
            assertEquals(f.name, f.max, x[f])
            repeat(1000) { x = GoalLogic.step(x, f, -1) }
            assertEquals(f.name, f.min, x[f])
        }
    }

    @Test
    fun aStepOtherThanOneIsReadAsOne() {
        assertEquals(8500, GoalLogic.step(Goals.DEFAULT, GoalField.STEPS, 40).steps)
    }

    @Test
    fun storedValuesOutOfBoundsOrNotNumbersFallBackToTheDefault() {
        val stored = mapOf("goal.steps" to "12000", "goal.distance_m" to "5", "goal.calories" to "lots", "goal.exercise_min" to "45")
        val g = GoalLogic.fromStored { stored[it] }
        assertEquals(12000, g.steps)
        assertEquals(Goals.DEFAULT.distanceM, g.distanceM)
        assertEquals(Goals.DEFAULT.calories, g.calories)
        assertEquals(45, g.exerciseMin)
        assertEquals(Goals.DEFAULT.sleepMin, g.sleepMin)
    }

    @Test
    fun progressIsBetweenZeroAndOne() {
        assertEquals(0f, GoalLogic.progress(null, 8000), 0f)
        assertEquals(0.5f, GoalLogic.progress(4000, 8000), 0f)
        assertEquals(1f, GoalLogic.progress(20000, 8000), 0f)
        assertEquals(1f, GoalLogic.progress(10, 0), 0f)
    }

    @Test
    fun goalsAreKeptOnThePhoneAndResetBringsTheDefaultsBack() {
        val prefs = AppPrefs(MemoryStore())
        assertEquals(Goals.DEFAULT, prefs.goals())
        val changed = GoalLogic.step(Goals.DEFAULT, GoalField.SLEEP, 1)
        prefs.saveGoals(changed)
        assertEquals(495, prefs.goals().sleepMin)
        prefs.resetGoals()
        assertEquals(Goals.DEFAULT, prefs.goals())
    }
}

class AlertLogicTest {
    private val settings = AlertSettings()
    private val hour = 3_600_000L

    @Test
    fun nothingWrongGivesNoAlert() {
        assertEquals(emptyList<Alert>(), AlertLogic.evaluate(AlertState(battery = 80, charging = false, lastDataAtMs = 0), settings, nowMs = hour))
    }

    @Test
    fun lowBatteryAtOrUnderTheThresholdAndNotCharging() {
        assertEquals(listOf(Alert(AlertKind.LOW_BATTERY, 20)), AlertLogic.evaluate(AlertState(battery = 20, charging = false), settings, 0))
        assertEquals(listOf(Alert(AlertKind.LOW_BATTERY, 5)), AlertLogic.evaluate(AlertState(battery = 5), settings, 0))
        assertEquals(emptyList<Alert>(), AlertLogic.evaluate(AlertState(battery = 21, charging = false), settings, 0))
        // charging is not a problem
        assertEquals(emptyList<Alert>(), AlertLogic.evaluate(AlertState(battery = 3, charging = true), settings, 0))
    }

    @Test
    fun theBatteryThresholdIsTheUsersChoice() {
        assertEquals(1, AlertLogic.evaluate(AlertState(battery = 35), settings.copy(lowBatteryPct = 40), 0).size)
        assertEquals(0, AlertLogic.evaluate(AlertState(battery = 35), settings.copy(lowBatteryPct = 30), 0).size)
    }

    @Test
    fun noDataAfterTheChosenNumberOfHours() {
        val state = AlertState(lastDataAtMs = 0)
        assertEquals(emptyList<Alert>(), AlertLogic.evaluate(state, settings, 11 * hour + 59 * 60_000))
        assertEquals(listOf(Alert(AlertKind.NO_DATA, 12)), AlertLogic.evaluate(state, settings, 12 * hour))
        assertEquals(listOf(Alert(AlertKind.NO_DATA, 30)), AlertLogic.evaluate(state, settings, 30 * hour + 5))
        assertEquals(1, AlertLogic.evaluate(state, settings.copy(noDataHours = 2), 2 * hour).size)
    }

    @Test
    fun anAppThatNeverHadDataRaisesNoDataAlert() {
        assertEquals(emptyList<Alert>(), AlertLogic.evaluate(AlertState(lastDataAtMs = null), settings, 100 * hour))
    }

    @Test
    fun notWornAndLinkLostShowAsTheStateSaysAndComeFirst() {
        val all = AlertLogic.evaluate(AlertState(battery = 10, notWorn = true, linkLost = true, lastDataAtMs = 0), settings, 13 * hour)
        assertEquals(
            listOf(AlertKind.LINK_LOST, AlertKind.NOT_WORN, AlertKind.LOW_BATTERY, AlertKind.NO_DATA),
            all.map { it.kind },
        )
    }

    @Test
    fun anAlertIsNotifiedOnceWhileItHolds() {
        val battery = Alert(AlertKind.LOW_BATTERY, 15)
        assertEquals(listOf(battery), AlertLogic.newlyRaised(emptySet(), listOf(battery)))
        assertEquals(emptyList<Alert>(), AlertLogic.newlyRaised(setOf(AlertKind.LOW_BATTERY), listOf(battery.copy(value = 14))))
        assertEquals(listOf(Alert(AlertKind.LINK_LOST)), AlertLogic.newlyRaised(setOf(AlertKind.LOW_BATTERY), listOf(battery, Alert(AlertKind.LINK_LOST))))
    }

    @Test
    fun alertSettingsAreKeptAndClamped() {
        val prefs = AppPrefs(MemoryStore())
        assertEquals(AlertSettings(), prefs.alerts())
        prefs.saveAlerts(AlertSettings(lowBatteryPct = 99, noDataHours = 0, notifications = true))
        val back = prefs.alerts()
        assertEquals(50, back.lowBatteryPct)
        assertEquals(1, back.noDataHours)
        assertTrue(back.notifications)
        assertEquals(5, AlertLogic.clampBattery(-3))
        assertEquals(48, AlertLogic.clampHours(500))
    }
}

class OnboardingPrefsTest {
    @Test
    fun theFirstRunCardShowsUntilItIsDismissedAndStaysDismissed() {
        val store = MemoryStore()
        assertFalse(AppPrefs(store).onboardingSeen)
        AppPrefs(store).onboardingSeen = true
        // a new run of the app reads the same store
        assertTrue(AppPrefs(store).onboardingSeen)
    }

    @Test
    fun theCardOrderIsKeptAndMergedWithTheDefault() {
        val store = MemoryStore()
        val default = CardOrder.fromModules(emptyList())
        val prefs = AppPrefs(store)
        assertEquals(default, prefs.cardOrder(default))
        val moved = CardOrder.move(default, CardId.SPO2, -1)
        prefs.saveCardOrder(moved)
        assertEquals(moved, AppPrefs(store).cardOrder(default))
    }
}

class CapabilityGroupsTest {
    private fun measure(key: String, verified: Boolean, estimate: Boolean = false, medical: Boolean = false, sensitive: Boolean = false) =
        Measure(
            key = key,
            summary = key,
            kind = "setting",
            commands = emptyList(),
            settings = null,
            supportFlag = null,
            tags = MeasureTags(estimate, medical, sensitive),
            defaultEnabledInApps = !(medical || sensitive),
            battery = "low",
            confidence = if (verified) "verified" else "unknown",
            verified = verified,
            unknownFields = emptyList(),
        )

    private val own = listOf(measure("steps", true), measure("heart_rate", false), measure("spo2", false, estimate = true), measure("blood_pressure", false, medical = true))
    private val universe = own + listOf(measure("temperature", false, estimate = true), measure("menstruation", false, sensitive = true))

    @Test
    fun measuresAreGroupedByVerificationAndWhatTheDeviceLacks() {
        val g = CapabilityGroups.build(own, universe, medical = false)
        assertEquals(listOf("steps"), g.getValue(CapabilityGroup.VERIFIED).map { it.measure.key })
        assertEquals(listOf("heart_rate", "spo2"), g.getValue(CapabilityGroup.UNCHECKED).map { it.measure.key })
        assertEquals(listOf("temperature"), g.getValue(CapabilityGroup.ABSENT).map { it.measure.key })
    }

    @Test
    fun medicalAndSensitiveRowsAppearOnlyWhenTheConfigSaysSo() {
        val off = CapabilityGroups.build(own, universe, medical = false).values.flatten().map { it.measure.key }
        assertFalse("blood_pressure" in off)
        assertFalse("menstruation" in off)
        val on = CapabilityGroups.build(own, universe, medical = true)
        assertTrue("blood_pressure" in on.getValue(CapabilityGroup.UNCHECKED).map { it.measure.key })
        assertTrue("menstruation" in on.getValue(CapabilityGroup.ABSENT).map { it.measure.key })
    }

    @Test
    fun theRealDevicesGroupFromTheSpecAndNoMedicalRowShowsByDefault() {
        for (device in listOf("band-qc-01", "ring-qc-01")) {
            val g = CapabilityGroups.forDevice(device, medical = false)
            val rows = g.values.flatten()
            assertTrue(device, rows.isNotEmpty())
            assertTrue(device, rows.none { it.measure.tags.medical || it.measure.tags.sensitive })
            // a measure is in exactly one group
            assertEquals(device, rows.size, rows.map { it.measure.key }.toSet().size)
        }
        // the ring lists temperature, the band lists it as not on this device
        assertTrue("temperature" in CapabilityGroups.forDevice("ring-qc-01", false).getValue(CapabilityGroup.UNCHECKED).map { it.measure.key } ||
            "temperature" in CapabilityGroups.forDevice("ring-qc-01", false).getValue(CapabilityGroup.VERIFIED).map { it.measure.key })
        assertTrue("temperature" in CapabilityGroups.forDevice("band-qc-01", false).getValue(CapabilityGroup.ABSENT).map { it.measure.key })
    }
}

class TodayMathTest {
    @Test
    fun aSparklineIsNormalisedAndAFlatOneSitsInTheMiddle() {
        assertEquals(listOf(0f, 0.5f, 1f), Sparkline.normalize(listOf(10.0, 15.0, 20.0)))
        assertEquals(listOf(0.5f, null, 0.5f), Sparkline.normalize(listOf(7.0, null, 7.0)))
        assertEquals(listOf<Float?>(null, null), Sparkline.normalize(listOf(null, null)))
        assertTrue(Sparkline.hasLine(listOf(1.0, null, 2.0)))
        assertFalse(Sparkline.hasLine(listOf(null, 2.0, null)))
    }

    @Test
    fun exerciseCountsFifteenMinutesPerBriskSlot() {
        assertEquals(0, ActivityMath.exerciseMinutes(listOf(10, 999, 0)))
        assertEquals(30, ActivityMath.exerciseMinutes(listOf(1000, 300, 2500)))
    }

    @Test
    fun theTemperatureRuleOfTheSpecTurnsRawSamplesIntoDegreesAndEmptySlots() {
        // 14 -> 33.4, 129 -> one empty slot, 130 -> two, 0 -> 32.0, 128 -> 44.8
        val d = TemperatureDecode.degrees(byteArrayOf(14, 129.toByte(), 130.toByte(), 0, 128.toByte())).map { it?.let { x -> Math.round(x * 10) / 10.0 } }
        assertEquals(listOf(33.4, null, null, null, 32.0, 44.8), d)
        val day = TemperatureDecode.day(2, byteArrayOf(14, 16, 129.toByte()))!!
        assertEquals(33.5, day.meanC, 1e-9)
        assertEquals(2, day.readings)
        assertNull(TemperatureDecode.day(0, byteArrayOf(130.toByte())))
    }

    @Test
    fun theWeekIsSevenDaysOldestFirst() {
        assertEquals(listOf(6, 5, 4, 3, 2, 1, 0), TodayLogic.OFFSETS)
        val data = TodayData(activity = listOf(DemoValues.activity(0), DemoValues.activity(6)))
        val week = TodayLogic.stepsWeek(data)
        assertEquals(7, week.size)
        assertNotNull(week.first())
        assertNull(week[1])
        assertEquals(DemoValues.activity(0).steps.toDouble(), week.last()!!, 0.0)
    }

    @Test
    fun nothingReadMeansNoScoresAtAll() {
        assertNull(TodayLogic.scores(TodayData(), Goals.DEFAULT, 190, LocalDate.of(2026, 12, 12)))
    }

    @Test
    fun aWeekOfDemoDaysGivesAllThreeScoresAndTheirTiers() {
        val data = TodayData(
            nights = (0..6).mapNotNull { DemoValues.sleep(it, simulated = true) },
            heart = (0..6).map { DemoValues.heartRateDay(it) },
            hrv = (0..6).map { DemoValues.hrvDay(it) },
        )
        val s = TodayLogic.scores(data, Goals.DEFAULT, 190, LocalDate.of(2026, 12, 12))!!
        assertEquals("2026-12-12", s.date)
        assertNotNull(s.rest.value)
        assertNotNull(s.recovery.value)
        assertNotNull(s.effort.value)
        // six earlier days of every input: building (3 to 13)
        assertEquals("building", s.recovery.tier)
        assertEquals("building", s.rest.tier)
    }

    @Test
    fun withoutSleepRestIsNotPossibleAndSaysWhy() {
        val data = TodayData(heart = listOf(DemoValues.heartRateDay(0)), hrv = listOf(DemoValues.hrvDay(0)))
        val s = TodayLogic.scores(data, Goals.DEFAULT, 190, LocalDate.of(2026, 12, 12))!!
        assertNull(s.rest.value)
        assertEquals("no_sleep", s.rest.notPossible)
        // a first day has nothing to compare with
        assertNull(s.recovery.value)
        assertEquals("no_baseline", s.recovery.notPossible)
    }

    @Test
    fun theSleepGoalIsTheNeedTheRestScoreUses() {
        val data = TodayData(nights = listOf(DemoValues.sleep(0, simulated = true)!!), heart = listOf(DemoValues.heartRateDay(0)))
        val lowNeed = TodayLogic.scores(data, Goals.DEFAULT.copy(sleepMin = 240), 190, LocalDate.of(2026, 12, 12))!!
        val highNeed = TodayLogic.scores(data, Goals.DEFAULT.copy(sleepMin = 720), 190, LocalDate.of(2026, 12, 12))!!
        assertTrue(lowNeed.rest.value!! > highNeed.rest.value!!)
    }
}
