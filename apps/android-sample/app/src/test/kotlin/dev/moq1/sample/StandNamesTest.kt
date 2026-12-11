package dev.moq1.sample

import org.junit.Assert.assertEquals
import org.junit.Test

// advertised names here are made up: a made-up prefix and the stand's 4-hex suffixes.
class StandNamesTest {
    @Test
    fun listedSuffixesGiveTheirNamesInAnyCase() {
        assertEquals("moq1 band 1", StandNames.displayName("XX_AD96", "band"))
        assertEquals("moq1 band 1", StandNames.displayName("XX_ad96", null))
        assertEquals("moq1 ring 1", StandNames.displayName("XX_B65A", "ring"))
        assertEquals("moq1 ring 2", StandNames.displayName("XX_35d2", "ring"))
    }

    @Test
    fun anUnlistedDeviceShowsItsCategoryAndSuffix() {
        assertEquals("moq1 band · 0F1E", StandNames.displayName("XX_0f1e", "band"))
        assertEquals("moq1 ring · 0F1E", StandNames.displayName("XX_0F1E", "ring"))
        assertEquals("moq1 device · 0F1E", StandNames.displayName("XX_0F1E", null))
    }

    @Test
    fun noSuffixGivesTheGenericNameNeverTheAdvertisedOne() {
        assertEquals("moq1 band", StandNames.displayName("no suffix here", "band"))
        assertEquals("moq1 device", StandNames.displayName(null, null))
    }

    @Test
    fun anEmptySlotMatchesNothing() {
        assertEquals("moq1 band · 0000", StandNames.displayName("XX_0000", "band"))
        assertEquals("moq1 band", StandNames.displayName("", "band"))
    }
}
