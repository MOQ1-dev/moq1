package dev.moq1.sdk

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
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
    fun selectorsAcceptTheFullNameTheStickerFormTheSuffixAndTheAdvertisedName() {
        for (s in listOf("moq1 ring 1", "MOQ1 Ring 1", "ring 1", "RING 1", " Ring  1 ", "b65a", "XX_b65a")) {
            assertTrue(s, StandNames.selects(s, "XX_B65A", "ring"))
            assertFalse(s, StandNames.selects(s, "XX_AD96", "band"))
        }
        for (s in listOf("moq1 band 1", "band 1", "BAND 1", "  Band   1 ")) {
            assertTrue(s, StandNames.selects(s, "XX_AD96", "band"))
            assertFalse(s, StandNames.selects(s, "XX_B65A", "ring"))
        }
        assertFalse(StandNames.selects("ring 2", "XX_B65A", "ring"))
        assertFalse(StandNames.selects("ring", "XX_B65A", "ring"))
        assertFalse(StandNames.selects("", "XX_B65A", "ring"))
        assertFalse(StandNames.selects(null, "XX_B65A", "ring"))
    }

    @Test
    fun selectorsAcceptTheShortFormOfAGenericName() {
        for (s in listOf("ring · 0F1E", "RING  ·  0f1e", "moq1 ring · 0F1E")) {
            assertTrue(s, StandNames.selects(s, "XX_0F1E", "ring"))
        }
        assertFalse(StandNames.selects("band · 0F1E", "XX_0F1E", "ring"))
    }

    @Test
    fun listedCategoryKnowsTheListedDevicesOnly() {
        assertEquals("ring", StandNames.listedCategory("ring 1"))
        assertEquals("ring", StandNames.listedCategory(" RING  1 "))
        assertEquals("ring", StandNames.listedCategory("moq1 ring 1"))
        assertEquals("band", StandNames.listedCategory("band 1"))
        assertEquals("band", StandNames.listedCategory("ad96"))
        assertEquals("band", StandNames.listedCategory("band 2")) // the empty slot still has a category
        assertNull(StandNames.listedCategory("ring 3"))
        assertNull(StandNames.listedCategory("XX_B65A"))
        assertNull(StandNames.listedCategory(""))
        assertNull(StandNames.listedCategory("ring 1", listOf(StandName("1234", "moq1 band 9", "band"))))
    }

    @Test
    fun anEmptySlotMatchesNothing() {
        val rows = listOf(StandName("", "moq1 band 2", "band"))
        assertEquals("moq1 band · 0000", StandNames.friendlyName("XX_0000", "band", rows))
        assertNull(StandNames.friendlyName("", "band", rows))
    }
}
