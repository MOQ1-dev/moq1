package dev.moq1.whitelabel

import dev.moq1.sdk.StandNames

/**
 * one device in the picker: its friendly name (from the stand name map; the advertised name holds a
 * model code and is never shown) and how close it is.
 */
data class PickerEntry(val address: String, val name: String, val rssi: Int, val bars: Int, val category: String? = null)

/** 4 bars for a strong signal down to 1 for a weak one: anything seen has at least one. */
fun signalBars(rssi: Int): Int = when {
    rssi >= -60 -> 4
    rssi >= -70 -> 3
    rssi >= -80 -> 2
    else -> 1
}

/**
 * the devices heard while the picker is open, nearest first. the signal is smoothed so the order
 * does not jump on every packet, and a device not heard for [staleAfterMs] is dropped.
 */
class PickerList(private val staleAfterMs: Long = 8_000) {
    // `name` is the advertised name: it stays in here and only its friendly name leaves (entries)
    private class Seen(var name: String, var rssi: Int, var at: Long, var category: String?)

    private val seen = LinkedHashMap<String, Seen>()

    fun seen(address: String, name: String, rssi: Int, nowMs: Long, category: String? = null) {
        val old = seen[address]
        if (old == null) {
            seen[address] = Seen(name, rssi, nowMs, category)
        } else {
            old.name = name
            // a packet that names no category (a scan response) does not erase one heard before
            if (category != null) old.category = category
            old.rssi = (old.rssi * 2 + rssi) / 3
            old.at = nowMs
        }
    }

    fun entries(nowMs: Long): List<PickerEntry> {
        seen.entries.removeAll { nowMs - it.value.at >= staleAfterMs }
        return seen.map { (address, s) ->
            PickerEntry(address, StandNames.displayName(s.name, s.category), s.rssi, signalBars(s.rssi), s.category)
        }
            .sortedWith(compareByDescending<PickerEntry> { it.rssi }.thenBy { it.name }.thenBy { it.address })
    }
}
