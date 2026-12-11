package dev.moq1.whitelabel.device

import dev.moq1.sdk.AdvertisementMatch
import dev.moq1.sdk.ManufacturerDataFilter
import dev.moq1.sdk.ScanFilter

/**
 * one android scan filter, described without android types so a JVM test can read it: a
 * manufacturer data rule and/or a service (full uuid). when both are set, an advertisement must
 * have both (android ANDs the parts of one filter).
 */
data class FilterSpec(val manufacturerData: ManufacturerDataFilter? = null, val service: String? = null)

/**
 * what the picker's scan looks for, built from the SDK's generated scan data (the specs): no uuid
 * or name prefix is written here.
 *
 * the default is one kind of device (the config's device category): an advertisement must carry the
 * manufacturer data rule and that category's 16-bit service. the rule comes from one band and two
 * rings seen on hardware day: the manufacturer data on all three units, the band's 16-bit service
 * on the band and the ring's on both rings. what a phone's scan does with it is to be checked on
 * the real device. the twin advertises the manufacturer data and its category's service too, so it
 * is found the same way. [everyDevice] is the escape hatch: every device of the family, as before
 * (manufacturer data alone, any category service, or the platform service).
 *
 * a platform whose spec names no 16-bit service for [kind] cannot be narrowed, so it lists every
 * device of the family.
 */
class ScanPlan(private val scan: ScanFilter, val kind: String?, everyDevice: Boolean) {
    /** true when only [kind] is listed. */
    val narrowed: Boolean = !everyDevice && kind != null && scan.categoryServices.any { it.category == kind }

    fun filters(): List<FilterSpec> {
        if (narrowed) {
            val services = scan.categoryServices.filter { it.category == kind }.map { it.uuid }
            val rules: List<ManufacturerDataFilter?> = scan.manufacturerData.ifEmpty { listOf(null) }
            return services.flatMap { s -> rules.map { FilterSpec(it, s) } }
        }
        return scan.manufacturerData.map { FilterSpec(manufacturerData = it) } +
            (scan.categoryServices.map { it.uuid } + scan.services).map { FilterSpec(service = it) }
    }

    /** the SDK's verdict on one advertisement ([match] from `Moq1Sdk.matchAdvertisement`), narrowed to [kind] by default. */
    fun accepts(match: AdvertisementMatch?): Boolean {
        if (match == null) return false
        if (!narrowed) return true
        val rules = scan.manufacturerData.isEmpty() || "manufacturerData" in match.matchedBy
        return rules && match.category == kind
    }
}
