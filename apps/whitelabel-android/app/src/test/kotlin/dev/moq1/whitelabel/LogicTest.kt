package dev.moq1.whitelabel

import dev.moq1.whitelabel.config.DeviceCapabilities
import dev.moq1.whitelabel.config.FeatureNeeds
import dev.moq1.whitelabel.config.Style
import dev.moq1.whitelabel.device.DemoValues
import dev.moq1.whitelabel.device.FakeDeviceClient
import dev.moq1.whitelabel.device.Target
import dev.moq1.whitelabel.theme.ThemeMath
import dev.moq1.whitelabel.theme.ThemeResolver
import dev.moq1.whitelabel.theme.Tokens
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LogicTest {
    @Test
    fun zonesAreFiftyToNinetyPercentOfTheMaximum() {
        assertEquals(listOf(95, 114, 133, 152, 171), (1..5).map { Zones.lowerBound(it, 190) })
        assertEquals(0, Zones.of(94, 190))
        assertEquals(1, Zones.of(95, 190))
        assertEquals(3, Zones.of(150, 190))
        assertEquals(5, Zones.of(190, 190))
        assertEquals(133 to 151, Zones.range(3, 190))
        assertEquals(171 to 190, Zones.range(5, 190))
    }

    @Test
    fun elapsedAndMinutesFormats() {
        assertEquals("0:07", formatElapsed(7))
        assertEquals("12:05", formatElapsed(725))
        assertEquals("1:01:01", formatElapsed(3661))
        assertEquals("7h 20", formatMinutes(440))
    }

    @Test
    fun capabilitiesComeFromTheSdkRegistry() {
        val band = DeviceCapabilities.fromSdk("band-qc-01")
        assertTrue(band.has("live_heart_rate"))
        assertFalse(band.has("temperature")) // the band has no temperature log in the spec
        assertTrue(band.unverified("live_heart_rate")) // live heart rate is not verified on a real band (hardware day, 2026-12-11)
        assertFalse(DeviceCapabilities.fromSdk("no-such-device").has("battery"))
        assertTrue(DeviceCapabilities.fromSdk("ring-qc-01").has("temperature"))
    }

    @Test
    fun gatingKeepsConfigOrderAndNamesMissingCapabilities() {
        val none = DeviceCapabilities.NONE
        val g = FeatureNeeds.gate(listOf("history", "sleep", "live", "integrations"), none)
        assertEquals(listOf("history", "integrations"), g.enabled)
        assertEquals(listOf("sleep", "live"), g.hidden.map { it.feature })
        assertEquals(listOf("sleep_history"), g.hidden[0].missing)
    }

    @Test
    fun cornersMapToTheWebAppsRadii() {
        fun radii(corners: String, theme: String = "clear") =
            ThemeResolver.resolve(Style(theme, null, null, "plain", "inter", corners)).radii
        assertEquals(listOf(2, 4, 6), radii("sharp").let { listOf(it.sm, it.md, it.lg) })
        assertEquals(listOf(10, 18, 26), radii("round").let { listOf(it.sm, it.md, it.lg) })
        assertEquals(listOf(Tokens.CLEAR_RADIUS_SM, Tokens.CLEAR_RADIUS_MD, Tokens.CLEAR_RADIUS_LG), radii("rounded").let { listOf(it.sm, it.md, it.lg) })
        assertEquals(Tokens.FRIENDLY_RADIUS_MD, radii("rounded", "friendly").md)
    }

    @Test
    fun brandAndAccentOverrideTheThemeAndGetReadableText() {
        val plain = ThemeResolver.resolve(Style("night", null, null, "plain", "inter", "rounded")).palette
        assertEquals(Tokens.NIGHT_COLOR_BRAND, plain.brand)
        assertTrue(plain.dark)
        val own = ThemeResolver.resolve(Style("clear", "#ea580c", "#000000", "tinted", "mono", "rounded"))
        assertEquals("#ea580c", own.palette.brand)
        assertEquals("#000000", own.palette.onBrand) // dark text reads better on this orange
        assertEquals("#ffffff", own.palette.onAccent)
        assertEquals("mono", own.font)
        assertFalse(own.background == Tokens.CLEAR_COLOR_BG) // tinted leans toward the brand colour
    }

    @Test
    fun colourMathBlendsAndParses() {
        assertEquals("#808080", ThemeMath.blend("#000000", "#ffffff", 0.5))
        assertEquals(0xFF112233.toInt(), ThemeMath.parse("#112233"))
        assertEquals("#000000", ThemeMath.textOn("#ffffff"))
        assertEquals("#ffffff", ThemeMath.textOn("#000000"))
    }

    @Test
    fun theFakeClientIsMarkedSimulatedAndFollowsItsTarget() = runBlocking {
        val fake = FakeDeviceClient()
        fake.connect(Target.Offline)
        assertTrue(fake.readings.value.simulated)
        assertEquals(DemoValues.BATTERY, fake.readings.value.battery)
        fake.startLiveHeartRate()
        assertEquals(DemoValues.heartRate(0), fake.readings.value.heartRate)
        fake.stopLiveHeartRate()
        assertFalse(fake.liveHeartRate)
        assertNull(fake.sleepHistory(9))
        assertEquals(7, fake.stepsHistory(7).size)
        assertEquals(0, fake.sleepHistory(0)!!.dayOffset)
    }

    @Test
    fun demoHeartRatesStayInARealisticRange() {
        assertTrue((0..200).all { DemoValues.heartRate(it) in 62..84 })
    }

    @Test
    fun theConfigLanguageBecomesALocale() {
        assertEquals("pt-BR", MainActivity.localeOf("pt").toLanguageTag())
        assertEquals("fr", MainActivity.localeOf("fr").toLanguageTag())
    }
}
