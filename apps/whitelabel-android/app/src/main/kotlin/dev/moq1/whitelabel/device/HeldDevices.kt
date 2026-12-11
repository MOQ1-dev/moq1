package dev.moq1.whitelabel.device

import dev.moq1.sdk.StandName
import dev.moq1.sdk.StandNames

/**
 * how the phone already holds a device. a computer or another phone can keep a band connected as a
 * bluetooth HID device (a mac shows it as a mouse): it then stops advertising and no scan finds it.
 */
enum class Held { CONNECTED, PAIRED }

/** a device the phone knows, as android reports it: [name] is the advertised name (never shown). */
data class HeldCandidate(val address: String, val name: String?, val connected: Boolean)

/** a held device of the family; [name] is the advertised name and stays out of the screens. */
data class HeldDevice(val address: String, val name: String, val held: Held, val category: String?)

/** which of the phone's connected and bonded devices the picker lists. pure: no android types. */
object HeldDevices {
    /**
     * the family members among [candidates]: a name whose suffix is in the stand name map, or one
     * [identify] knows (the SDK's family check; it answers the device category, or null). with a
     * [kind] and not [everyDevice], a device whose category is known and differs is left out; one
     * of unknown category stays. connected before paired, then by name and address; one device
     * once, as connected when both.
     */
    fun select(
        candidates: List<HeldCandidate>,
        kind: String?,
        everyDevice: Boolean,
        identify: (String) -> String?,
        rows: List<StandName> = StandNames.table,
    ): List<HeldDevice> {
        val byAddress = LinkedHashMap<String, HeldCandidate>()
        for (c in candidates) {
            val old = byAddress[c.address]
            byAddress[c.address] = if (old == null) c else old.copy(name = old.name ?: c.name, connected = old.connected || c.connected)
        }
        val out = ArrayList<HeldDevice>()
        for (c in byAddress.values) {
            val name = c.name ?: continue
            val suffix = StandNames.suffix(name)
            val row = suffix?.let { s -> rows.firstOrNull { it.suffix.isNotEmpty() && it.suffix.uppercase() == s } }
            val identified = identify(name)
            if (row == null && identified == null) continue
            val category = row?.category?.takeIf { it.isNotEmpty() } ?: identified
            if (!everyDevice && kind != null && category != null && category != kind) continue
            out.add(HeldDevice(c.address, name, if (c.connected) Held.CONNECTED else Held.PAIRED, category))
        }
        return out.sortedWith(compareBy<HeldDevice> { it.held.ordinal }.thenBy { StandNames.displayName(it.name, it.category, rows) }.thenBy { it.address })
    }
}
