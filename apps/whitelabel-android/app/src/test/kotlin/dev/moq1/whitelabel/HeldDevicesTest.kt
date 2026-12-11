package dev.moq1.whitelabel

import dev.moq1.sdk.StandName
import dev.moq1.whitelabel.device.Held
import dev.moq1.whitelabel.device.HeldCandidate
import dev.moq1.whitelabel.device.HeldDevice
import dev.moq1.whitelabel.device.HeldDevices
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

// names here are made up: a made-up prefix and 4-hex suffixes of a made-up name map
class HeldDevicesTest {
    private val rows = listOf(
        StandName("AD96", "moq1 band 1", "band"),
        StandName("B65A", "moq1 ring 1", "ring"),
        StandName("35D2", "moq1 ring 2", "ring"),
        StandName("", "moq1 empty slot", "ring"),
        StandName("0A0A", "moq1 mystery 1", ""),
    )

    // the SDK's family check stand-in: a made-up prefix names a ring
    private val identify = { name: String -> if (name.startsWith("ID_")) "ring" else null }

    private fun cand(address: String, name: String?, connected: Boolean = false) = HeldCandidate(address, name, connected)

    private fun select(c: List<HeldCandidate>, kind: String? = "band", every: Boolean = false) =
        HeldDevices.select(c, kind, every, identify, rows)

    @Test
    fun onlyDevicesOfTheFamilyAndTheChosenKindAreListed() {
        val out = select(
            listOf(
                cand("1", "XX_AD96", true),
                cand("2", "XX_B65A", true), // a ring: not the chosen kind
                cand("3", "headphones", true), // not of the family
                cand("4", "XX_1234", false), // a suffix that is not in the map
                cand("5", null, true), // no name
            ),
        )
        assertEquals(listOf("1"), out.map { it.address })
        assertEquals(Held.CONNECTED, out.single().held)
        assertEquals("band", out.single().category)
    }

    @Test
    fun theEscapeHatchListsEveryKind() {
        val out = select(listOf(cand("1", "XX_AD96", true), cand("2", "XX_B65A", true)), every = true)
        assertEquals(listOf("1", "2"), out.map { it.address })
    }

    @Test
    fun theSdksFamilyCheckAdmitsANameTheMapLacks() {
        val ring = select(listOf(cand("1", "ID_ring_77")), kind = "ring")
        assertEquals(listOf("1"), ring.map { it.address })
        assertEquals("ring", ring.single().category)
        // and it names its category, so a band list leaves it out
        assertEquals(emptyList<HeldDevice>(), select(listOf(cand("1", "ID_ring_77")), kind = "band"))
    }

    @Test
    fun aDeviceOfUnknownCategoryStaysInAKindList() {
        val out = select(listOf(cand("1", "XX_0A0A", true)), kind = "band")
        assertEquals(listOf("1"), out.map { it.address })
        assertNull(out.single().category)
    }

    @Test
    fun anEmptySuffixSlotMatchesNothing() {
        assertEquals(emptyList<HeldDevice>(), select(listOf(cand("1", "XX_")), kind = null))
    }

    @Test
    fun connectedComesBeforePairedThenByNameAndAddress() {
        val out = select(
            listOf(
                cand("9", "XX_B65A", false),
                cand("8", "XX_35D2", false),
                cand("7", "XX_AD96", false),
                cand("6", "XX_35D2", true),
            ),
            kind = null,
        )
        // paired ones by friendly name: band 1, ring 1, ring 2
        assertEquals(listOf("6", "7", "9", "8"), out.map { it.address })
        assertEquals(listOf(Held.CONNECTED, Held.PAIRED, Held.PAIRED, Held.PAIRED), out.map { it.held })
    }

    @Test
    fun aDeviceBothConnectedAndPairedIsListedOnceAsConnected() {
        val out = select(listOf(cand("1", "XX_AD96", false), cand("1", "XX_AD96", true)))
        assertEquals(1, out.size)
        assertEquals(Held.CONNECTED, out.single().held)
    }

    @Test
    fun nothingHeldIsNothingListed() {
        assertFalse(select(emptyList()).isNotEmpty())
    }
}
