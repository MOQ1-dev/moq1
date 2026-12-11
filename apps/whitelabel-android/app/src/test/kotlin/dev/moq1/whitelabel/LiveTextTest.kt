package dev.moq1.whitelabel

import org.junit.Assert.assertEquals
import org.junit.Test

class LiveTextTest {
    private val measuring = "measuring, about 30 s"

    @Test
    fun noValueOrZeroWhileLinkedSaysItIsMeasuring() {
        assertEquals(measuring, LiveText.heartRate(null, true, measuring))
        assertEquals(measuring, LiveText.heartRate(0, true, measuring))
    }

    @Test
    fun theFirstValueAboveZeroIsShown() {
        assertEquals("72", LiveText.heartRate(72, true, measuring))
    }

    @Test
    fun withNoLinkItIsADash() {
        assertEquals("--", LiveText.heartRate(null, false, measuring))
    }
}
