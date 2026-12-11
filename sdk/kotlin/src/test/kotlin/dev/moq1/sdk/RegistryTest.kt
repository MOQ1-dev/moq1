package dev.moq1.sdk

import dev.moq1.sdk.generated.CapabilityIds
import dev.moq1.sdk.generated.Commands
import dev.moq1.sdk.generated.DeviceIds
import dev.moq1.sdk.generated.Notifications
import dev.moq1.sdk.generated.PlatformIds
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class RegistryTest {
    private val band = DeviceIds.BAND_QC_01

    @Test
    fun measuresAreListedPerDeviceWithUniqueKeys() {
        for (id in Moq1Sdk.deviceIds) {
            val keys = Moq1Sdk.measuresFor(id).map { it.key }
            assertTrue(keys.contains("heart_rate"))
            assertEquals(keys.size, keys.toSet().size)
        }
    }

    @Test
    fun medicalMeasuresAndMenstruationAreOffByDefault() {
        val list = Moq1Sdk.measuresFor(band)
        for (key in listOf("blood_pressure", "blood_sugar", "ecg", "menstruation")) {
            val m = list.first { it.key == key }
            assertFalse(key, m.defaultEnabledInApps)
        }
        assertTrue(list.first { it.key == "blood_pressure" }.tags.estimate)
        assertTrue(list.first { it.key == "menstruation" }.tags.sensitive)
    }

    @Test
    fun listsTheBandUnderItsPlatform() {
        assertTrue(band in Moq1Sdk.deviceIds)
        assertEquals(PlatformIds.QC_WIRELESS, Moq1Sdk.platformOf(band))
        assertTrue(band in Moq1Sdk.platformInfo(PlatformIds.QC_WIRELESS).devices)
        assertEquals(Moq1Sdk.deviceIds.toSet(), setOf(DeviceIds.BAND_QC_01, DeviceIds.RING_QC_01))
        assertEquals(listOf(PlatformIds.QC_WIRELESS), Moq1Sdk.platformIds)
    }

    @Test
    fun buildsTheScanFilterFromThePlatformsGattServices() {
        val services = Moq1Sdk.platformSpec(PlatformIds.QC_WIRELESS).services
        val uart = services.first { it.name == "uart" }
        val scan = Moq1Sdk.scanFilter(PlatformIds.QC_WIRELESS)
        assertEquals(listOf(uart.uuid.lowercase()), scan.services)
        // after connecting, every service of the platform may be used (the platform service included)
        assertTrue(scan.optionalServices.containsAll(services.map { it.uuid.lowercase() }))
    }

    // --- advertising

    private val bandService = "0000fe00-0000-1000-8000-00805f9b34fb"
    private val ringService = "0000fee7-0000-1000-8000-00805f9b34fb"
    private val platformService = "6e40fff0-b5a3-f393-e0a9-e50e24dcca9e"
    private val realManufacturerData = mapOf(0x1234 to byteArrayOf(0xFE.toByte(), 0xE7.toByte(), 1, 2, 3, 4, 5, 6))

    @Test
    fun theScanFilterCarriesWhatRealUnitsAdvertise() {
        val scan = Moq1Sdk.scanFilter(PlatformIds.QC_WIRELESS)
        assertFalse(scan.platformServiceAdvertised)
        assertEquals(listOf(platformService), scan.services.map { it.lowercase() }.filter { it.startsWith("6e40fff0") })
        assertEquals(1, scan.manufacturerData.size)
        val m = scan.manufacturerData.single()
        assertEquals(0x1234, m.companyIdentifier)
        assertEquals(listOf(0xFE, 0xE7), m.dataPrefix)
        assertEquals(listOf(0xFE.toByte(), 0xE7.toByte()), m.prefixBytes().toList())
        assertEquals(
            setOf(CategoryService(bandService, "band"), CategoryService(ringService, "ring")),
            scan.categoryServices.toSet(),
        )
    }

    @Test
    fun aCategoryFilterNeedsThatServiceAndTheManufacturerData() {
        val scan = Moq1Sdk.scanFilter(PlatformIds.QC_WIRELESS)
        val band = Moq1Sdk.scanFilterForCategory(PlatformIds.QC_WIRELESS, "band")
        assertEquals(bandService, band.service)
        assertEquals(scan.manufacturerData, band.manufacturerData)
        assertEquals(scan.optionalServices, band.optionalServices)
        val ring = scan.forCategory("ring")
        assertEquals(ringService, ring.service)
        assertEquals(listOf(0xFE, 0xE7), ring.manufacturerData.single().dataPrefix)
        assertThrows(CodecError::class.java) { scan.forCategory("watch") }
    }

    @Test
    fun aBandAdvertisingFe00IsABand() {
        val match = Moq1Sdk.matchAdvertisement(listOf(bandService.uppercase()))!!
        assertEquals(PlatformIds.QC_WIRELESS, match.platform)
        assertEquals(listOf("categoryService"), match.matchedBy)
        assertEquals("band", match.category)
        assertEquals(listOf(DeviceIds.BAND_QC_01), match.devices)
    }

    @Test
    fun aRingAdvertisingFee7IsARing() {
        val match = Moq1Sdk.matchAdvertisement(listOf(ringService), realManufacturerData)!!
        assertEquals(listOf("manufacturerData", "categoryService"), match.matchedBy)
        assertEquals("ring", match.category)
        assertEquals(listOf(DeviceIds.RING_QC_01), match.devices)
        assertEquals(listOf(DeviceIds.RING_QC_01), Moq1Sdk.devicesOfCategory(PlatformIds.QC_WIRELESS, "ring"))
    }

    @Test
    fun manufacturerDataAloneMatchesWithoutACategory() {
        val match = Moq1Sdk.matchAdvertisement(emptyList(), realManufacturerData)!!
        assertEquals(listOf("manufacturerData"), match.matchedBy)
        assertNull(match.category)
        assertEquals(emptyList<String>(), match.devices)
    }

    @Test
    fun aWrongCompanyOrPrefixDoesNotMatch() {
        assertNull(Moq1Sdk.matchAdvertisement(emptyList(), mapOf(0x4321 to byteArrayOf(0xFE.toByte(), 0xE7.toByte(), 1))))
        assertNull(Moq1Sdk.matchAdvertisement(emptyList(), mapOf(0x1234 to byteArrayOf(0xFE.toByte(), 0x00, 1))))
        assertNull(Moq1Sdk.matchAdvertisement(emptyList(), mapOf(0x1234 to byteArrayOf(0xFE.toByte()))))
        assertNull(Moq1Sdk.matchAdvertisement(listOf("0000180a-0000-1000-8000-00805f9b34fb")))
        assertNull(Moq1Sdk.matchAdvertisement(listOf(bandService), platformId = "nope"))
    }

    @Test
    fun thePlatformServiceAloneMatchesByService() {
        val match = Moq1Sdk.matchAdvertisement(listOf(platformService))!!
        assertEquals(listOf("service"), match.matchedBy)
        assertNull(match.category)
    }

    @Test
    fun hasNoIdentifyRulesForTheBandNoSourceForThem() {
        assertNull(Moq1Sdk.deviceInfo(band).identify)
        assertEquals(emptyList<IdentifyMatch>(), Moq1Sdk.identifyDevice("anything", "anything"))
    }

    @Test
    fun deviceInfoIsReadFromTheRegistry() {
        val info = Moq1Sdk.deviceInfo(band)
        assertEquals(band, info.id)
        assertEquals("maker-a", info.maker)
        assertEquals(PlatformIds.QC_WIRELESS, info.platform)
    }

    @Test
    fun unknownIdsFailWithACodecError() {
        val e = assertThrows(CodecError::class.java) { Moq1Sdk.codec("nope") }
        assertTrue(e.message!!.contains("unknown device"))
        assertThrows(CodecError::class.java) { Moq1Sdk.scanFilter("nope") }
    }

    @Test
    fun theGeneratedConstantsMatchTheSpec() {
        val spec = Moq1Sdk.deviceSpec(band)
        val packet = spec.commands.filter { (it.transport ?: "packet") == "packet" }.map { it.name }
        assertEquals(packet, Commands.BandQc01.ALL)
        assertEquals(packet, Moq1Sdk.commandNames(band))
        assertEquals(spec.notifications.map { it.name }, Notifications.BandQc01.ALL)
        assertEquals("battery", Commands.BandQc01.BATTERY)
        assertEquals("sleep_history", CapabilityIds.SLEEP_HISTORY)
        assertEquals(CapabilityIds.SLEEP_HISTORY in Moq1Sdk.capabilityIds, true)
    }

    @Test
    fun theCodecIsSharedPerDevice() {
        assertSame(Moq1Sdk.codec(band), Moq1Sdk.codec(band))
    }

    // --- capabilities

    @Test
    fun coversEveryCapabilityIdForEveryDevice() {
        for (id in Moq1Sdk.deviceIds) {
            assertEquals(Moq1Sdk.capabilityIds, Moq1Sdk.capabilities(id).keys.toList())
        }
    }

    @Test
    fun offersSleepToTheBandAndNotTemperatureWithAReason() {
        assertTrue(Moq1Sdk.hasCapability(band, CapabilityIds.SLEEP_HISTORY))
        val temperature = Moq1Sdk.capabilities(band).getValue(CapabilityIds.TEMPERATURE)
        assertFalse(temperature.available)
        assertTrue(temperature.reason!!.contains("temperature_history"))
        assertFalse(CapabilityIds.TEMPERATURE in Moq1Sdk.availableCapabilities(band))
        assertTrue(CapabilityIds.LIVE_HEART_RATE in Moq1Sdk.availableCapabilities(band))
        assertFalse(Moq1Sdk.hasCapability(band, "no_such_capability"))
    }

    @Test
    fun countsMultiPacketBlocksAndListsTheUnknownFieldsItReliesOn() {
        val caps = Moq1Sdk.capabilities(band)
        assertTrue(caps.getValue("hrv_history").unknownFields.contains("hrv_history.values.values"))
        assertTrue(caps.getValue("steps_history").unknownFields.contains("steps_history.slot.calories"))
        assertEquals(emptyList<String>(), caps.getValue("battery").unknownFields)
    }

    @Test
    fun onlyWhatHardwareDayProvedIsVerified() {
        val caps = Moq1Sdk.capabilities(band)
        val verified = caps.filterValues { it.confidence == "verified" }.keys
        assertEquals(
            setOf("battery", "firmware_version", "hardware_version", "sleep_history", "spo2_history"),
            verified,
        )
        assertNotEquals("verified", caps.getValue("live_heart_rate").confidence)
        assertNotEquals("verified", caps.getValue("time_sync").confidence)
        assertEquals("unknown", caps.getValue("temperature").confidence)
    }

    // --- codec by name

    private val codec = Moq1Sdk.codec(band)

    @Test
    fun encodesByCommandNameAndDecodesBack() {
        val bytes =
            codec.encodeRequest(
                Commands.BandQc01.SET_TIME,
                mapOf("year" to 26L, "month" to 12L, "day" to 8L, "hour" to 10L, "minute" to 30L, "second" to 45L, "language" to "english"),
            )
        assertEquals(16, bytes.size)
        assertEquals("english", codec.decode(bytes, Direction.REQUEST).fields["language"])
    }

    @Test
    fun looksUpCharacteristicsByNameAndByUuid() {
        val write = codec.characteristic("uart.write")
        assertEquals("write", write.role)
        assertEquals("uart.write", codec.characteristic(write.uuid.uppercase()).ref)
        assertNull(codec.findCharacteristic("uart.nope"))
        assertEquals("uart.write", codec.writeCharacteristic(codec.defaultFraming).ref)
        assertEquals("uart.notify", codec.notifyCharacteristic(codec.defaultFraming).ref)
        assertEquals("device_information.firmware_revision", codec.characteristicOf("firmware_version").ref)
    }

    @Test
    fun picksDirectionAndFramingFromTheCharacteristic() {
        val request = codec.encodeRequest("battery")
        val answer = codec.encodeResponse("battery", mapOf("level" to 64L, "charging" to false))
        assertEquals("request", codec.decodeFrom("uart.write", request).kind)
        val d = codec.decodeFrom("uart.notify", answer)
        assertEquals("response", d.kind)
        assertEquals(mapOf<String, Any?>("level" to 64L, "charging" to false), d.fields)
    }

    @Test
    fun decodesAReadCommand() {
        assertEquals("V1", codec.decodeRead("firmware_version", "V1".toByteArray()).fields["version"])
        assertThrows(CodecError::class.java) { codec.decodeRead("battery", ByteArray(0)) }
    }

    @Test
    fun enumCodeAndFieldSpecComeFromTheSpec() {
        val f = codec.fieldSpec("realtime_start", Direction.REQUEST, "data_type")
        assertNotNull(f.values)
        assertEquals(f.values!!.entries.first { it.value == "spo2" }.key.toInt(), codec.enumCode("realtime_start", Direction.REQUEST, "data_type", "spo2"))
    }
}
