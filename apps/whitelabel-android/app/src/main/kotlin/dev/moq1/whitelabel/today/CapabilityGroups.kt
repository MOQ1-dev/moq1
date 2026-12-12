package dev.moq1.whitelabel.today

import dev.moq1.sdk.Measure
import dev.moq1.sdk.Moq1Sdk
import dev.moq1.whitelabel.visibleMeasures

/** where a measure stands for the device: proven on hardware, listed but not yet proven, or not on it. */
enum class CapabilityGroup { VERIFIED, UNCHECKED, ABSENT }

/** one row of the capability screen; [measure] is the spec's entry (for the absent ones, the entry of a device that has it). */
data class CapabilityRow(val measure: Measure, val group: CapabilityGroup)

object CapabilityGroups {
    /**
     * the capability screen's rows, in three groups, from the spec's measures. [own] are the device's
     * measures; [universe] are the measures of every device of the family, so what another device has
     * and this one lacks can be listed as "not on this device". medical and sensitive measures
     * (blood pressure, menstruation and the like) are left out unless [medical] (the config's
     * `medicalMeasures`) is on, in all three groups.
     */
    fun build(own: List<Measure>, universe: List<Measure>, medical: Boolean): Map<CapabilityGroup, List<CapabilityRow>> {
        val mine = visibleMeasures(own, null, medical)
        val ownKeys = own.map { it.key }.toSet()
        val absent = visibleMeasures(universe, null, medical)
            .filter { it.key !in ownKeys }
            .distinctBy { it.key }
        return mapOf(
            CapabilityGroup.VERIFIED to mine.filter { it.verified }.map { CapabilityRow(it, CapabilityGroup.VERIFIED) },
            CapabilityGroup.UNCHECKED to mine.filter { !it.verified }.map { CapabilityRow(it, CapabilityGroup.UNCHECKED) },
            CapabilityGroup.ABSENT to absent.map { CapabilityRow(it, CapabilityGroup.ABSENT) },
        )
    }

    /** the groups for a device id, from the SDK's registry (which is generated from the specs). */
    fun forDevice(deviceId: String, medical: Boolean): Map<CapabilityGroup, List<CapabilityRow>> {
        val own = runCatching { Moq1Sdk.measuresFor(deviceId) }.getOrDefault(emptyList())
        val universe = Moq1Sdk.deviceIds.flatMap { id -> runCatching { Moq1Sdk.measuresFor(id) }.getOrDefault(emptyList()) }
        return build(own, universe, medical)
    }
}
