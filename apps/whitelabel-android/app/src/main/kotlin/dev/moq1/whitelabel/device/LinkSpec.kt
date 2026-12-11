package dev.moq1.whitelabel.device

import dev.moq1.sdk.AdvertisementMatch
import dev.moq1.sdk.Moq1Sdk
import java.util.UUID

/**
 * what the links need to know about a device, read from the generated SDK (the specs) and never
 * written out here: what to scan for and the characteristics to listen to. every value is
 * below `verified` in the spec: to be checked on the real device.
 */
class LinkSpec(val deviceId: String) {
    val platformId: String = Moq1Sdk.platformOf(deviceId)

    /** the platform's scan filter: real units match its manufacturer data or a 16-bit service, the twin the platform service. */
    val scan = Moq1Sdk.scanFilter(platformId)

    /** the platform service (the twin advertises it; real units do not). */
    val scanService: UUID = UUID.fromString(scan.services.first())

    /** every notify characteristic of the device: a link subscribes to all of them. */
    val notifyCharacteristics: List<UUID> = notifyOf(deviceId)

    /** the 16-bit services (full uuids) that name a category on air. */
    val categoryServices: List<UUID> = scan.categoryServices.map { UUID.fromString(it.uuid) }

    /** the device category of the app's device ("band", "ring"): the kind the picker lists by default. */
    val kind: String = Moq1Sdk.deviceInfo(deviceId).category

    /** what the picker's scan looks for: [kind] only, or every device of the family. */
    fun plan(everyDevice: Boolean): ScanPlan = ScanPlan(scan, kind, everyDevice)

    /** the category of a device by its advertised name, by the SDK's name rules; null when it knows none. */
    fun categoryOfName(name: String): String? =
        Moq1Sdk.identifyDevice(name, null, platformId).firstOrNull()?.let { Moq1Sdk.deviceInfo(it.device).category }

    /** one advertisement against the SDK's filters; null when it is not one of ours. */
    fun match(serviceUuids: Collection<UUID>, manufacturerData: Map<Int, ByteArray>): AdvertisementMatch? =
        Moq1Sdk.matchAdvertisement(serviceUuids.map { it.toString() }, manufacturerData, platformId)

    /**
     * the device to talk to for a picked unit: when its category names a device other than the app's
     * (a ring picked by a band config), that device; else the app's own.
     */
    fun deviceFor(category: String?): String {
        if (category == null) return deviceId
        val of = Moq1Sdk.devicesOfCategory(platformId, category)
        return if (deviceId in of || of.isEmpty()) deviceId else of.first()
    }

    companion object {
        /** client characteristic configuration descriptor: a bluetooth standard, not part of the specs. */
        val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

        /** a write is cut into pieces of at most this many bytes (the default ATT payload, MTU 23 minus 3). */
        const val WRITE_CHUNK = 20

        fun notifyOf(deviceId: String): List<UUID> =
            Moq1Sdk.codec(deviceId).chars.values.filter { it.role == "notify" }.map { UUID.fromString(it.uuid) }
    }
}
