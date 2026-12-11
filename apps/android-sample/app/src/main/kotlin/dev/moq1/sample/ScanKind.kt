package dev.moq1.sample

/**
 * what the sample scans for: one kind of device by default (a band), or every device of the
 * family. all values come from [Protocol] (checked against the spec by a python test).
 *
 * the rule for one kind: the manufacturer data and that kind's 16-bit service together. it comes
 * from one band and two rings seen on hardware day: the manufacturer data on all three units, the
 * band's 16-bit service on the band, the ring's on both rings. the twin advertises the same two.
 * what a phone's scan does with it is to be checked on the real device.
 */
object ScanKind {
    const val BAND = "band"
    const val RING = "ring"

    /** every device of the family: the manufacturer data alone, either 16-bit service, or the uart service. */
    const val ANY = "any"

    /** one scan filter: [withData] asks for the manufacturer data, [service] for a service (full uuid). */
    data class Spec(val withData: Boolean, val service: String?)

    /** the kind named by the launch extra `kind` (any case); anything else, or none, is the default: a band. */
    fun parse(extra: String?): String = when (extra?.trim()?.lowercase()) {
        RING -> RING
        ANY -> ANY
        else -> BAND
    }

    /** the 16-bit service that names [kind] on air; null for [ANY]. */
    fun serviceOf(kind: String): String? = when (kind) {
        BAND -> Protocol.ADV_SERVICE_BAND
        RING -> Protocol.ADV_SERVICE_RING
        else -> null
    }

    fun specs(kind: String): List<Spec> {
        val service = serviceOf(kind) ?: return listOf(
            Spec(true, null),
            Spec(false, Protocol.ADV_SERVICE_BAND),
            Spec(false, Protocol.ADV_SERVICE_RING),
            Spec(false, Protocol.UART_SERVICE),
        )
        return listOf(Spec(true, service))
    }

    /** true when [data] (the manufacturer data of the company id) starts with the platform's prefix. */
    fun hasData(data: ByteArray?): Boolean =
        data != null && data.size >= 2 &&
            (data[0].toInt() and 0xFF) == Protocol.ADV_PREFIX_0 && (data[1].toInt() and 0xFF) == Protocol.ADV_PREFIX_1

    /** one advertisement (its service uuids, lower case, and the manufacturer data) against [kind]. */
    fun accepts(kind: String, services: Collection<String>, data: ByteArray?): Boolean {
        val service = serviceOf(kind) ?: return true // the platform filter already let it through
        return service in services && hasData(data)
    }
}
