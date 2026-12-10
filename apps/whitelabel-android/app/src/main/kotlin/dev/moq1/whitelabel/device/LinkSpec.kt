package dev.moq1.whitelabel.device

import dev.moq1.sdk.Moq1Sdk
import java.util.UUID

/**
 * what the links need to know about a device, read from the generated SDK (the specs) and never
 * written out here: the service to scan for and the characteristics to listen to. every value is
 * below `verified` in the spec: to be checked on the real device.
 */
class LinkSpec(val deviceId: String) {
    /** the service the platform's devices advertise (the scan filter). */
    val scanService: UUID = UUID.fromString(Moq1Sdk.scanFilter(Moq1Sdk.platformOf(deviceId)).services.first())

    /** every notify characteristic of the device: a link subscribes to all of them. */
    val notifyCharacteristics: List<UUID> =
        Moq1Sdk.codec(deviceId).chars.values.filter { it.role == "notify" }.map { UUID.fromString(it.uuid) }

    companion object {
        /** client characteristic configuration descriptor: a bluetooth standard, not part of the specs. */
        val CCCD: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")

        /** a write is cut into pieces of at most this many bytes (the default ATT payload, MTU 23 minus 3). */
        const val WRITE_CHUNK = 20
    }
}
