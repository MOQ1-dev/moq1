package dev.moq1.whitelabel

import org.junit.Assert.assertEquals
import org.junit.Test

class DevicePickerTest {
    private fun PickerList.names(now: Long) = entries(now).map { it.name }

    @Test
    fun nearestFirst() {
        val list = PickerList()
        list.seen("AA:00:00:00:00:01", "band 1", -80, 0)
        list.seen("AA:00:00:00:00:02", "ring 1", -50, 0)
        list.seen("AA:00:00:00:00:03", "band 2", -65, 0)
        assertEquals(listOf("ring 1", "band 2", "band 1"), list.names(0))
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
        list.seen("AA:00:00:00:00:09", "ring 1", -60, 0)
        list.seen("AA:00:00:00:00:02", "band 2", -60, 0)
        list.seen("AA:00:00:00:00:01", "band 2", -60, 0)
        assertEquals(
            listOf("AA:00:00:00:00:01", "AA:00:00:00:00:02", "AA:00:00:00:00:09"),
            list.entries(0).map { it.address },
        )
    }

    @Test
    fun oneNoisyPacketDoesNotReorder() {
        val list = PickerList()
        repeat(5) {
            list.seen("A", "band 1", -60, it * 100L)
            list.seen("B", "band 2", -75, it * 100L)
        }
        list.seen("B", "band 2", -40, 600) // a spike
        assertEquals(listOf("band 1", "band 2"), list.names(600))
    }

    @Test
    fun aSteadyChangeDoesReorder() {
        val list = PickerList()
        list.seen("A", "band 1", -60, 0)
        list.seen("B", "band 2", -70, 0)
        repeat(10) { list.seen("B", "band 2", -40, 100L * (it + 1)) }
        assertEquals(listOf("band 2", "band 1"), list.names(1000))
    }

    @Test
    fun silentDevicesAreDroppedAfterTheStaleTime() {
        val list = PickerList(staleAfterMs = 8_000)
        list.seen("A", "band 1", -60, 0)
        list.seen("B", "band 2", -70, 5_000)
        assertEquals(listOf("band 1", "band 2"), list.names(7_999))
        assertEquals(listOf("band 2"), list.names(8_000))
        assertEquals(emptyList<String>(), list.names(13_000))
    }

    @Test
    fun aDeviceSeenAgainComesBack() {
        val list = PickerList(staleAfterMs = 8_000)
        list.seen("A", "band 1", -60, 0)
        assertEquals(emptyList<String>(), list.names(9_000))
        list.seen("A", "band 1", -60, 10_000)
        assertEquals(listOf("band 1"), list.names(10_000))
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
        list.seen("A", "band 1", -75, 0)
        assertEquals(2, list.entries(0).single().bars)
    }
}
