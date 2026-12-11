package dev.moq1.whitelabel

import dev.moq1.sdk.CategoryService
import dev.moq1.sdk.Moq1Sdk
import dev.moq1.sdk.ScanFilter
import dev.moq1.whitelabel.device.FilterSpec
import dev.moq1.whitelabel.device.LinkSpec
import dev.moq1.whitelabel.device.ScanPlan
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

// no uuid or company id is written here: everything is read from the SDK's generated scan data
class ScanPlanTest {
    private val platform = Moq1Sdk.platformOf("band-qc-01")
    private val scan = Moq1Sdk.scanFilter(platform)
    private val rule = scan.manufacturerData.first()
    private fun serviceOf(category: String) = scan.categoryServices.first { it.category == category }.uuid

    /** an advertisement as a real unit sends it: the manufacturer data rule, optionally a category service. */
    private fun advert(category: String?, withData: Boolean = true) = Moq1Sdk.matchAdvertisement(
        listOfNotNull(category?.let { serviceOf(it) }),
        if (withData) mapOf(rule.companyIdentifier to rule.prefixBytes() + byteArrayOf(1, 2, 3)) else emptyMap(),
        platform,
    )

    @Test
    fun theBandListsOnlyDevicesWithTheManufacturerDataAndTheBandService() {
        val plan = ScanPlan(scan, "band", everyDevice = false)
        assertTrue(plan.narrowed)
        assertEquals(listOf(FilterSpec(rule, serviceOf("band"))), plan.filters())
        assertTrue(plan.accepts(advert("band")))
        assertFalse(plan.accepts(advert("ring")))
    }

    @Test
    fun theRingListsOnlyDevicesWithTheManufacturerDataAndTheRingService() {
        val plan = ScanPlan(scan, "ring", everyDevice = false)
        assertEquals(listOf(FilterSpec(rule, serviceOf("ring"))), plan.filters())
        assertTrue(plan.accepts(advert("ring")))
        assertFalse(plan.accepts(advert("band")))
    }

    @Test
    fun oneHalfOfTheRuleIsNotEnough() {
        val plan = ScanPlan(scan, "band", everyDevice = false)
        assertNotNull(advert("band", withData = false))
        assertFalse(plan.accepts(advert("band", withData = false))) // service without the manufacturer data
        assertNotNull(advert(null))
        assertFalse(plan.accepts(advert(null))) // manufacturer data alone: no category
        assertFalse(plan.accepts(null))
    }

    @Test
    fun theTwinIsFoundTheSameWay() {
        // the twin advertises the manufacturer data and its category's 16-bit service (and the platform service)
        val twin = Moq1Sdk.matchAdvertisement(
            listOf(serviceOf("ring"), scan.services.first()),
            mapOf(rule.companyIdentifier to rule.prefixBytes()),
            platform,
        )
        assertTrue(ScanPlan(scan, "ring", false).accepts(twin))
        assertFalse(ScanPlan(scan, "band", false).accepts(twin))
    }

    @Test
    fun theEscapeHatchListsEveryDeviceOfTheFamily() {
        val plan = ScanPlan(scan, "band", everyDevice = true)
        assertFalse(plan.narrowed)
        val filters = plan.filters()
        assertTrue(FilterSpec(manufacturerData = rule) in filters)
        for (c in scan.categoryServices) assertTrue(FilterSpec(service = c.uuid) in filters)
        for (s in scan.services) assertTrue(FilterSpec(service = s) in filters)
        assertTrue(plan.accepts(advert("band")))
        assertTrue(plan.accepts(advert("ring")))
        assertTrue(plan.accepts(advert(null)))
        assertTrue(plan.accepts(advert("ring", withData = false)))
        assertFalse(plan.accepts(null))
    }

    @Test
    fun aSpecWithoutAServiceForTheKindCannotBeNarrowed() {
        val bare = ScanFilter(scan.services, scan.optionalServices, scan.manufacturerData, listOf(CategoryService(serviceOf("ring"), "ring")))
        val plan = ScanPlan(bare, "band", everyDevice = false)
        assertFalse(plan.narrowed)
        assertTrue(plan.accepts(advert(null)))
        assertNull(ScanPlan(bare, null, false).kind)
        assertFalse(ScanPlan(bare, null, false).narrowed)
    }

    @Test
    fun theLinkSpecKnowsItsKindFromTheSdk() {
        assertEquals("band", LinkSpec("band-qc-01").kind)
        assertEquals("ring", LinkSpec("ring-qc-01").kind)
        assertTrue(LinkSpec("ring-qc-01").plan(false).narrowed)
        assertFalse(LinkSpec("ring-qc-01").plan(true).narrowed)
    }

    @Test
    fun theViewModelTakesTheKindFromTheConfigsDevice() {
        assertEquals("band", AppViewModel.kindOf("band-qc-01"))
        assertEquals("ring", AppViewModel.kindOf("ring-qc-01"))
        assertNull(AppViewModel.kindOf("no-such-device"))
    }
}
