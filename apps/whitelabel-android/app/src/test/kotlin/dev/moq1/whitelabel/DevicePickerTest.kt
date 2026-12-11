package dev.moq1.whitelabel

import dev.moq1.whitelabel.device.Held
import dev.moq1.whitelabel.device.HeldDevice
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

// advertised names here are made up: a made-up prefix and the stand's 4-hex suffixes.
// the picker shows the friendly names of the stand name map, never the advertised names.
class DevicePickerTest {
    private val band1 = "XX_AD96" // moq1 band 1
    private val ring1 = "XX_B65A" // moq1 ring 1
    private val ring2 = "XX_35D2" // moq1 ring 2

    private fun PickerList.names(now: Long) = entries(now).map { it.name }

    @Test
    fun nearestFirst() {
        val list = PickerList()
        list.seen("AA:00:00:00:00:01", band1, -80, 0)
        list.seen("AA:00:00:00:00:02", ring1, -50, 0)
        list.seen("AA:00:00:00:00:03", ring2, -65, 0)
        assertEquals(listOf("moq1 ring 1", "moq1 ring 2", "moq1 band 1"), list.names(0))
    }

    @Test
    fun theCategoryIsKeptWhenALaterPacketNamesNone() {
        val list = PickerList()
        list.seen("A", "x", -60, 0, "ring")
        list.seen("A", "x", -60, 10, null)
        list.seen("B", "y", -70, 0)
        assertEquals(listOf("ring", null), list.entries(10).map { it.category })
    }

    @Test
    fun tiesGoByNameThenAddress() {
        val list = PickerList()
        list.seen("AA:00:00:00:00:09", ring1, -60, 0)
        list.seen("AA:00:00:00:00:02", band1, -60, 0)
        list.seen("AA:00:00:00:00:01", band1, -60, 0)
        assertEquals(
            listOf("AA:00:00:00:00:01", "AA:00:00:00:00:02", "AA:00:00:00:00:09"),
            list.entries(0).map { it.address },
        )
    }

    @Test
    fun oneNoisyPacketDoesNotReorder() {
        val list = PickerList()
        repeat(5) {
            list.seen("A", band1, -60, it * 100L)
            list.seen("B", ring2, -75, it * 100L)
        }
        list.seen("B", ring2, -40, 600) // a spike
        assertEquals(listOf("moq1 band 1", "moq1 ring 2"), list.names(600))
    }

    @Test
    fun aSteadyChangeDoesReorder() {
        val list = PickerList()
        list.seen("A", band1, -60, 0)
        list.seen("B", ring2, -70, 0)
        repeat(10) { list.seen("B", ring2, -40, 100L * (it + 1)) }
        assertEquals(listOf("moq1 ring 2", "moq1 band 1"), list.names(1000))
    }

    @Test
    fun silentDevicesAreDroppedAfterTheStaleTime() {
        val list = PickerList(staleAfterMs = 8_000)
        list.seen("A", band1, -60, 0)
        list.seen("B", ring2, -70, 5_000)
        assertEquals(listOf("moq1 band 1", "moq1 ring 2"), list.names(7_999))
        assertEquals(listOf("moq1 ring 2"), list.names(8_000))
        assertEquals(emptyList<String>(), list.names(13_000))
    }

    @Test
    fun aDeviceSeenAgainComesBack() {
        val list = PickerList(staleAfterMs = 8_000)
        list.seen("A", band1, -60, 0)
        assertEquals(emptyList<String>(), list.names(9_000))
        list.seen("A", band1, -60, 10_000)
        assertEquals(listOf("moq1 band 1"), list.names(10_000))
    }

    @Test
    fun signalBarThresholds() {
        assertEquals(4, signalBars(-30))
        assertEquals(4, signalBars(-60))
        assertEquals(3, signalBars(-61))
        assertEquals(3, signalBars(-70))
        assertEquals(2, signalBars(-71))
        assertEquals(2, signalBars(-80))
        assertEquals(1, signalBars(-81))
        assertEquals(1, signalBars(-120))
    }

    @Test
    fun entriesCarryTheirBars() {
        val list = PickerList()
        list.seen("A", band1, -75, 0)
        assertEquals(2, list.entries(0).single().bars)
    }

    @Test
    fun anUnlistedDeviceShowsItsCategoryAndSuffix() {
        val list = PickerList()
        list.seen("A", "XX_0f1e", -60, 0, "band")
        assertEquals(listOf("moq1 band · 0F1E"), list.names(0))
        // a packet with no category yet: the generic device name, which turns into the band one later
        val late = PickerList()
        late.seen("A", "XX_0f1e", -60, 0)
        assertEquals(listOf("moq1 device · 0F1E"), late.names(0))
        late.seen("A", "XX_0f1e", -60, 10, "ring")
        assertEquals(listOf("moq1 ring · 0F1E"), late.names(10))
    }

    @Test
    fun heldDevicesComeAfterWhatWasHeardAndNeverTwice() {
        val heard = PickerList().apply { seen("A", band1, -70, 0, "band") }.entries(0)
        val held = heldEntries(
            listOf(
                HeldDevice("A", band1, Held.CONNECTED, "band"), // also heard: once, as heard
                HeldDevice("B", ring1, Held.CONNECTED, "ring"),
                HeldDevice("C", ring2, Held.PAIRED, "ring"),
            ),
        )
        val merged = mergePickerEntries(heard, held)
        assertEquals(listOf("A", "B", "C"), merged.map { it.address })
        assertEquals(listOf(null, Held.CONNECTED, Held.PAIRED), merged.map { it.held })
        assertEquals(listOf("moq1 band 1", "moq1 ring 1", "moq1 ring 2"), merged.map { it.name })
        assertEquals(0, merged[1].bars)
    }

    @Test
    fun theEmptyHintFollowsTheKindAndTheEscapeHatch() {
        assertEquals(EmptyHint.BAND, emptyHint("band", false))
        assertEquals(EmptyHint.RING, emptyHint("ring", false))
        assertEquals(EmptyHint.DEVICE, emptyHint("band", true))
        assertEquals(EmptyHint.DEVICE, emptyHint(null, false))
        assertEquals(EmptyHint.DEVICE, emptyHint("scale", false))
    }

    @Test
    fun theAdvertisedNameIsNeverShown() {
        val list = PickerList()
        list.seen("A", band1, -60, 0, "band")
        list.seen("B", "no suffix here", -70, 0)
        for (entry in list.entries(0)) assertFalse(entry.name.contains("XX_") || entry.name.contains("suffix"))
        assertEquals(listOf("moq1 band 1", "moq1 device"), list.names(0))
    }
}
