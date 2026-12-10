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
        assertEquals(
            services.filter { it.name != "uart" }.map { it.uuid.lowercase() },
            scan.optionalServices.take(services.size - 1),
        )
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
    fun nothingIsVerifiedOnARealBandYet() {
        for (cap in Moq1Sdk.capabilities(band).values) assertNotEquals("verified", cap.confidence)
        assertEquals("unknown", Moq1Sdk.capabilities(band).getValue("temperature").confidence)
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
