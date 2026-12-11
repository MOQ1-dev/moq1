package dev.moq1.sdk

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

// The advertised names here are made up: a made-up prefix and the stand's 4-hex suffixes.
class StandNamesTest {
    @Test
    fun theGeneratedTableHasTheAgreedRows() {
        assertEquals(
            listOf(
                StandName("AD96", "moq1 band 1", "band"),
                StandName("", "moq1 band 2", "band"),
                StandName("B65A", "moq1 ring 1", "ring"),
                StandName("35D2", "moq1 ring 2", "ring"),
            ),
            StandNames.table,
        )
    }

    @Test
    fun mapsTheListedSuffixesInAnyCase() {
        assertEquals("moq1 band 1", StandNames.friendlyName("XX_AD96", "band"))
        assertEquals("moq1 band 1", StandNames.friendlyName("XX_ad96", "band"))
        assertEquals("moq1 ring 1", StandNames.friendlyName("XX_B65A", "ring"))
        assertEquals("moq1 ring 2", StandNames.friendlyName("XX_35d2"))
    }

    @Test
    fun namesAnUnlistedDeviceOfTheFamilyByCategoryAndSuffix() {
        assertEquals("moq1 band · 0F1E", StandNames.friendlyName("XX_0f1e", "band"))
        assertEquals("moq1 ring · 0F1E", StandNames.friendlyName("XX_0F1E", "ring"))
        assertEquals("moq1 device · 0F1E", StandNames.friendlyName("XX_0F1E", null))
        assertEquals("moq1 device · 0F1E", StandNames.friendlyName("XX_0F1E", "watch"))
    }

    @Test
    fun noSuffixMeansNoFriendlyNameButNeverTheAdvertisedName() {
        assertNull(StandNames.friendlyName("Speaker", "band"))
        assertNull(StandNames.friendlyName(null, "band"))
        assertEquals("moq1 band", StandNames.displayName("Speaker", "band"))
        assertEquals("moq1 device", StandNames.displayName(null))
        assertEquals("moq1 band 1", StandNames.displayName("XX_AD96", "band"))
    }

    @Test
    fun anEmptySlotMatchesNothing() {
        val rows = listOf(StandName("", "moq1 band 2", "band"))
        assertEquals("moq1 band · 0000", StandNames.friendlyName("XX_0000", "band", rows))
        assertNull(StandNames.friendlyName("", "band", rows))
    }
}
