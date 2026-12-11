package dev.moq1.sample

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ScanKindTest {
    private val data = byteArrayOf(Protocol.ADV_PREFIX_0.toByte(), Protocol.ADV_PREFIX_1.toByte(), 9)

    @Test
    fun aBandIsTheDefault() {
        assertEquals(ScanKind.BAND, ScanKind.parse(null))
        assertEquals(ScanKind.BAND, ScanKind.parse("nonsense"))
        assertEquals(ScanKind.RING, ScanKind.parse(" Ring "))
        assertEquals(ScanKind.ANY, ScanKind.parse("ANY"))
    }

    @Test
    fun oneKindIsTheManufacturerDataWithThatKindsService() {
        assertEquals(listOf(ScanKind.Spec(true, Protocol.ADV_SERVICE_BAND)), ScanKind.specs(ScanKind.BAND))
        assertEquals(listOf(ScanKind.Spec(true, Protocol.ADV_SERVICE_RING)), ScanKind.specs(ScanKind.RING))
    }

    @Test
    fun anyKindIsEveryDeviceOfTheFamily() {
        val specs = ScanKind.specs(ScanKind.ANY)
        assertEquals(4, specs.size)
        assertTrue(ScanKind.Spec(true, null) in specs)
        assertTrue(ScanKind.Spec(false, Protocol.UART_SERVICE) in specs)
        assertNull(ScanKind.serviceOf(ScanKind.ANY))
    }

    @Test
    fun anAdvertisementNeedsBothHalvesOfTheRule() {
        val band = listOf(Protocol.ADV_SERVICE_BAND)
        assertTrue(ScanKind.accepts(ScanKind.BAND, band, data))
        assertFalse(ScanKind.accepts(ScanKind.BAND, listOf(Protocol.ADV_SERVICE_RING), data))
        assertFalse(ScanKind.accepts(ScanKind.BAND, band, null))
        assertFalse(ScanKind.accepts(ScanKind.BAND, band, byteArrayOf(1, 2, 3)))
        assertFalse(ScanKind.accepts(ScanKind.BAND, band, byteArrayOf(Protocol.ADV_PREFIX_0.toByte())))
        assertTrue(ScanKind.accepts(ScanKind.RING, listOf(Protocol.ADV_SERVICE_RING), data))
        assertTrue(ScanKind.accepts(ScanKind.ANY, emptyList(), null))
    }
}
