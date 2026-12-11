package dev.moq1.whitelabel

import dev.moq1.sdk.StandNames
import dev.moq1.whitelabel.device.Held
import dev.moq1.whitelabel.device.HeldDevice

/**
 * one device in the picker: its friendly name (from the stand name map; the advertised name holds a
 * model code and is never shown) and how close it is. a [held] entry is one the phone already has
 * (connected to it or paired): it is not advertising, so it has no signal (0 bars).
 */
data class PickerEntry(
    val address: String,
    val name: String,
    val rssi: Int,
    val bars: Int,
    val category: String? = null,
    val held: Held? = null,
)

/** the held devices as picker rows, friendly names only. */
fun heldEntries(devices: List<HeldDevice>): List<PickerEntry> =
    devices.map { PickerEntry(it.address, StandNames.displayName(it.name, it.category), 0, 0, it.category, it.held) }

/**
 * what the picker lists: what was heard, nearest first, then what the phone holds (connected before
 * paired, as given). a device both heard and held is listed once, as heard.
 */
fun mergePickerEntries(heard: List<PickerEntry>, held: List<PickerEntry>): List<PickerEntry> {
    val heardAddresses = heard.map { it.address }.toSet()
    return heard + held.filter { it.address !in heardAddresses }
}

/** which wording an empty picker gets: for a band, for a ring, or for any device. */
enum class EmptyHint { BAND, RING, DEVICE }

/** a list of one kind says that kind; the escape hatch (every device) and kinds other than band or ring say "device". */
fun emptyHint(kind: String?, everyDevice: Boolean): EmptyHint = when {
    everyDevice -> EmptyHint.DEVICE
    kind == "band" -> EmptyHint.BAND
    kind == "ring" -> EmptyHint.RING
    else -> EmptyHint.DEVICE
}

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
