// Hand-written. Convenience over the generated resources: codecs per device, capability queries,
// scan filters and device identification. One app works with every device in the registry.
package dev.moq1.sdk

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/**
 * One capability of one device. `confidence` is the lowest among the spec entries it relies on
 * (order: verified, vendor-doc, community, unknown). `unknownFields` lists every request or
 * response field it relies on whose own confidence is unknown, as dotted paths such as
 * `steps_history.slot.calories`. `reason` is set when the capability is not available.
 */
data class Capability(
    val available: Boolean,
    val feature: String,
    val commands: List<String>,
    val notifications: List<String>,
    val confidence: String,
    val unknownFields: List<String>,
    val reason: String? = null,
)

/**
 * Rules an app uses to tell this device from others of its platform. Only present when a source
 * gives them; never guessed. Prefixes are matched case-sensitively.
 */
data class IdentifyRules(
    val namePrefixes: List<String>,
    val hardwareRevisionPrefixes: List<String>,
    val confidence: String,
    val source: List<String>,
)

data class DeviceInfo(
    val id: String,
    val name: String,
    val summary: String,
    val category: String,
    val platform: String,
    val maker: String,
    val status: String,
    val features: List<String>,
    val identify: IdentifyRules?,
)

/** Manufacturer data a real unit advertises: company id and the payload's first bytes. */
data class ManufacturerDataFilter(val companyIdentifier: Int, val dataPrefix: List<Int>) {
    /** The prefix as bytes (for android's `ScanFilter.Builder.setManufacturerData`). */
    fun prefixBytes(): ByteArray = ByteArray(dataPrefix.size) { dataPrefix[it].toByte() }
}

/** An advertised 16-bit service (full UUID, lower case) that names a device category. */
data class CategoryService(val uuid: String, val category: String)

/**
 * Scan filter of a platform. `services` is the platform service (the twin advertises it; real
 * units do not when `platformServiceAdvertised` is false); real units match `manufacturerData` or
 * one of `categoryServices`, which also tells band from ring. `optionalServices` are the services
 * an app may need after connecting. All UUIDs are lower case.
 */
data class ScanFilter(
    val services: List<String>,
    val optionalServices: List<String>,
    val manufacturerData: List<ManufacturerDataFilter> = emptyList(),
    val categoryServices: List<CategoryService> = emptyList(),
    val platformServiceAdvertised: Boolean = true,
) {
    /**
     * The one filter that finds only devices of [category] ("band" or "ring"): that category's
     * 16-bit service together with the manufacturer data rule, both in the same advertisement.
     * The rule comes from one band and two rings on the hardware day: all three advertised the
     * manufacturer data, the band the FE00 service and both rings FEE7. Throws [CodecError] when
     * the platform has no service for the category (a wider filter would list the wrong kind).
     */
    fun forCategory(category: String): CategoryScanFilter {
        val service =
            categoryServices.firstOrNull { it.category == category }
                ?: throw CodecError("no $category service in the scan filter")
        return CategoryScanFilter(category, service.uuid, manufacturerData, optionalServices)
    }
}

/** A scan filter for one category: the advertisement must carry [service] and match [manufacturerData]. */
data class CategoryScanFilter(
    val category: String,
    val service: String,
    val manufacturerData: List<ManufacturerDataFilter>,
    val optionalServices: List<String>,
)

/**
 * An advertisement that matched a platform's scan filter. `matchedBy` holds "service",
 * "manufacturerData" and/or "categoryService"; `category` is the category the advertised 16-bit
 * service names (null when none did); `devices` are the registry's devices of that category.
 */
data class AdvertisementMatch(
    val platform: String,
    val matchedBy: List<String>,
    val category: String?,
    val devices: List<String>,
)

data class PlatformInfo(
    val id: String,
    val name: String,
    val summary: String,
    val scan: ScanFilter,
    val devices: List<String>,
)

/** A device whose identify rules matched; `matchedBy` is "name" and/or "hardwareRevision". */
data class IdentifyMatch(val device: String, val matchedBy: List<String>)

/**
 * The registry of devices generated from the specs (`moq1 sdk`), read from the JSON resources next
 * to this class. Nothing here names a protocol value: ask the registry, then talk through a
 * [Codec].
 */
object Moq1Sdk {
    private const val RESOURCE_DIR = "/dev/moq1/sdk/"

    private class Data(
        val deviceSpecs: Map<String, Spec>,
        val platformSpecs: Map<String, Spec>,
        val devices: Map<String, DeviceInfo>,
        val platforms: Map<String, PlatformInfo>,
        val capabilityIds: List<String>,
        val capabilitySummaries: Map<String, String>,
        val capabilities: Map<String, Map<String, Capability>>,
        val commandNames: Map<String, List<String>>,
        val readCommandNames: Map<String, List<String>>,
        val notificationNames: Map<String, List<String>>,
    )

    private fun resource(name: String): JsonObject {
        val stream =
            Moq1Sdk::class.java.getResourceAsStream(RESOURCE_DIR + name)
                ?: throw CodecError("SDK resource $name is missing from the library")
        val text = stream.use { String(it.readBytes(), Charsets.UTF_8) }
        return Json.parseToJsonElement(text).obj(name)
    }

    private fun load(): Data {
        val specs = resource("specs.json")
        val reg = resource("registry.json")
        fun specsOf(key: String) =
            (specs.sub(key) ?: JsonObject(emptyMap())).entries.associate { (id, v) -> id to Spec.fromJson(v) }

        fun names(key: String) =
            (reg.sub(key) ?: JsonObject(emptyMap())).entries.associate { (id, _) -> id to (reg.sub(key)!!.strings(id) ?: emptyList()) }

        val devices =
            (reg.sub("devices") ?: JsonObject(emptyMap())).entries.associate { (id, v) -> id to deviceInfo(v.obj("device $id")) }
        val platforms =
            (reg.sub("platforms") ?: JsonObject(emptyMap())).entries.associate { (id, v) -> id to platformInfo(v.obj("platform $id")) }
        val caps =
            (reg.sub("capabilities") ?: JsonObject(emptyMap())).entries.associate { (id, v) ->
                id to v.obj("capabilities of $id").entries.associate { (cap, c) -> cap to capability(c.obj("capability $cap")) }
            }
        val summaries =
            (reg.sub("capabilitySummaries") ?: JsonObject(emptyMap())).entries.associate { (id, v) ->
                id to ((v as? kotlinx.serialization.json.JsonPrimitive)?.content ?: "")
            }
        return Data(
            deviceSpecs = specsOf("devices"),
            platformSpecs = specsOf("platforms"),
            devices = devices,
            platforms = platforms,
            capabilityIds = reg.strings("capabilityIds") ?: emptyList(),
            capabilitySummaries = summaries,
            capabilities = caps,
            commandNames = names("commandNames"),
            readCommandNames = names("readCommandNames"),
            notificationNames = names("notificationNames"),
        )
    }

    private fun capability(o: JsonObject) =
        Capability(
            available = o.bool("available") ?: false,
            feature = o.str("feature") ?: "",
            commands = o.strings("commands") ?: emptyList(),
            notifications = o.strings("notifications") ?: emptyList(),
            confidence = o.str("confidence") ?: "unknown",
            unknownFields = o.strings("unknownFields") ?: emptyList(),
            reason = o.str("reason"),
        )

    private fun deviceInfo(o: JsonObject) =
        DeviceInfo(
            id = o.str("id") ?: "",
            name = o.str("name") ?: "",
            summary = o.str("summary") ?: "",
            category = o.str("category") ?: "",
            platform = o.str("platform") ?: "",
            maker = o.str("maker") ?: "",
            status = o.str("status") ?: "",
            features = o.strings("features") ?: emptyList(),
            identify = o.sub("identify")?.let {
                IdentifyRules(
                    namePrefixes = it.strings("namePrefixes") ?: emptyList(),
                    hardwareRevisionPrefixes = it.strings("hardwareRevisionPrefixes") ?: emptyList(),
                    confidence = it.str("confidence") ?: "unknown",
                    source = it.strings("source") ?: emptyList(),
                )
            },
        )

    private fun platformInfo(o: JsonObject): PlatformInfo {
        val scan = o.sub("scan") ?: JsonObject(emptyMap())
        return PlatformInfo(
            id = o.str("id") ?: "",
            name = o.str("name") ?: "",
            summary = o.str("summary") ?: "",
            scan =
                ScanFilter(
                    services = scan.strings("services") ?: emptyList(),
                    optionalServices = scan.strings("optionalServices") ?: emptyList(),
                    manufacturerData =
                        (scan.list("manufacturerData") ?: emptyList()).map {
                            val m = it.obj("manufacturerData entry")
                            ManufacturerDataFilter(
                                companyIdentifier = m.int("companyIdentifier") ?: 0,
                                dataPrefix = (m.list("dataPrefix") ?: emptyList()).map { b -> (b as kotlinx.serialization.json.JsonPrimitive).content.toInt() },
                            )
                        },
                    categoryServices =
                        (scan.list("categoryServices") ?: emptyList()).map {
                            val c = it.obj("categoryServices entry")
                            CategoryService(c.str("uuid") ?: "", c.str("category") ?: "")
                        },
                    platformServiceAdvertised = scan.bool("platformServiceAdvertised") ?: true,
                ),
            devices = o.strings("devices") ?: emptyList(),
        )
    }

    private val data: Data by lazy { load() }
    private val codecs = java.util.concurrent.ConcurrentHashMap<String, Codec>()

    private fun <T> known(table: Map<String, T>, kind: String, id: String): T =
        table[id] ?: throw CodecError("unknown $kind ${pyQuote(id)}; known: ${table.keys.sorted().joinToString(", ")}")

    /** Every device in the registry, in id order. */
    val deviceIds: List<String> get() = data.devices.keys.toList()

    /** Every platform (protocol family) in the registry. */
    val platformIds: List<String> get() = data.platforms.keys.toList()

    /** Every capability id, in definition order. */
    val capabilityIds: List<String> get() = data.capabilityIds

    /** One line of plain text per capability id. */
    val capabilitySummaries: Map<String, String> get() = data.capabilitySummaries

    /** The merged spec of a device. */
    fun deviceSpec(id: String): Spec = known(data.deviceSpecs, "device", id)

    /** The spec of a platform (shared framing, UUIDs and common commands). */
    fun platformSpec(id: String): Spec = known(data.platformSpecs, "platform", id)

    /** The codec of a device (one instance per device, safe to share). */
    fun codec(deviceId: String): Codec = codecs.getOrPut(deviceId) { Codec(deviceSpec(deviceId)) }

    /** All capabilities of a device, available or not (with the reason), in definition order. */
    fun capabilities(deviceId: String): Map<String, Capability> = known(data.capabilities, "device", deviceId)

    /** The capability ids the device offers. */
    fun availableCapabilities(deviceId: String): List<String> =
        capabilities(deviceId).filterValues { it.available }.keys.toList()

    /** Does the device offer this capability? An id the registry does not know is false. */
    fun hasCapability(deviceId: String, capability: String): Boolean = capabilities(deviceId)[capability]?.available ?: false

    fun platformOf(deviceId: String): String = deviceInfo(deviceId).platform

    fun deviceInfo(deviceId: String): DeviceInfo = known(data.devices, "device", deviceId)

    fun platformInfo(platformId: String): PlatformInfo = known(data.platforms, "platform", platformId)

    /** The scan filter of a platform: what its devices advertise and the extra services. */
    fun scanFilter(platformId: String): ScanFilter = platformInfo(platformId).scan

    /** The scan filter that finds only one category of a platform ("band" or "ring"). */
    fun scanFilterForCategory(platformId: String, category: String): CategoryScanFilter =
        scanFilter(platformId).forCategory(category)

    /** The registry's devices of one category on one platform, in id order. */
    fun devicesOfCategory(platformId: String, category: String): List<String> =
        deviceIds.filter { data.devices.getValue(it).let { d -> d.platform == platformId && d.category == category } }

    /**
     * Match one advertisement (its service UUIDs, any case, and its manufacturer data by company
     * id) against the scan filters; the first platform that matches wins, or only `platformId`.
     * Null when nothing matches. The category comes from the advertised 16-bit service alone.
     */
    fun matchAdvertisement(
        serviceUuids: Collection<String>,
        manufacturerData: Map<Int, ByteArray> = emptyMap(),
        platformId: String? = null,
    ): AdvertisementMatch? {
        val uuids = serviceUuids.map { it.lowercase() }.toSet()
        for (pid in platformIds) {
            if (platformId != null && pid != platformId) continue
            val scan = data.platforms.getValue(pid).scan
            val by = ArrayList<String>()
            if (scan.services.any { it in uuids }) by.add("service")
            val mfr =
                scan.manufacturerData.any { f ->
                    val bytes = manufacturerData[f.companyIdentifier]
                    bytes != null && bytes.size >= f.dataPrefix.size &&
                        f.dataPrefix.indices.all { (bytes[it].toInt() and 0xFF) == f.dataPrefix[it] }
                }
            if (mfr) by.add("manufacturerData")
            val cats = scan.categoryServices.filter { it.uuid in uuids }.map { it.category }.distinct()
            if (cats.isNotEmpty()) by.add("categoryService")
            if (by.isEmpty()) continue
            val category = cats.singleOrNull()
            return AdvertisementMatch(pid, by, category, category?.let { devicesOfCategory(pid, it) } ?: emptyList())
        }
        return null
    }

    /** Packet command names of a device. */
    fun commandNames(deviceId: String): List<String> = known(data.commandNames, "device", deviceId)

    /** Commands read from a GATT characteristic (no packet is written). */
    fun readCommandNames(deviceId: String): List<String> = known(data.readCommandNames, "device", deviceId)

    fun notificationNames(deviceId: String): List<String> = known(data.notificationNames, "device", deviceId)

    /**
     * Devices whose identify rules match, best first (more rules matched, then id order). A device
     * with no identify rules never matches: the spec has no source for them. Prefixes are matched
     * case-sensitively. An empty list means "unknown device of this platform".
     */
    fun identifyDevice(name: String?, hardwareRevision: String? = null, platformId: String? = null): List<IdentifyMatch> {
        val out = ArrayList<IdentifyMatch>()
        for (id in deviceIds) {
            val info = data.devices.getValue(id)
            if (platformId != null && info.platform != platformId) continue
            val rules = info.identify ?: continue
            val by = ArrayList<String>()
            if (name != null && rules.namePrefixes.any { name.startsWith(it) }) by.add("name")
            if (hardwareRevision != null && rules.hardwareRevisionPrefixes.any { hardwareRevision.startsWith(it) }) {
                by.add("hardwareRevision")
            }
            if (by.isNotEmpty()) out.add(IdentifyMatch(id, by))
        }
        return out.sortedWith(compareBy<IdentifyMatch> { -it.matchedBy.size }.thenBy { it.device })
    }
}
