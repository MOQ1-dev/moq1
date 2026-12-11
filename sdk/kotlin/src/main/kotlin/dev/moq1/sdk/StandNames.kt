package dev.moq1.sdk

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

/** One row of the stand name map (generated from stand/names.json). */
data class StandName(val suffix: String, val name: String, val category: String)

/**
 * Friendly names for the stand's real devices. The advertised name of a real unit ends in 4 hex
 * digits; the part before them is a maker model code that apps must not show, so an app shows
 * [displayName] (or [friendlyName]) instead. The table comes from the generated resource
 * `stand-names.json`.
 */
object StandNames {
    private const val RESOURCE = "/dev/moq1/sdk/stand-names.json"
    private val tail = Regex("[0-9a-fA-F]{4}$")

    /** The generated table, in file order. */
    val table: List<StandName> by lazy { parse(read()) }

    private fun read(): String {
        val stream =
            StandNames::class.java.getResourceAsStream(RESOURCE)
                ?: throw CodecError("SDK resource stand-names.json is missing from the library")
        return stream.use { String(it.readBytes(), Charsets.UTF_8) }
    }

    /** Parse the resource text (also used by tests with their own table). */
    fun parse(text: String): List<StandName> =
        (Json.parseToJsonElement(text).obj("stand-names.json").list("devices") ?: emptyList()).map {
            val o: JsonObject = it.obj("stand name")
            StandName(o.str("suffix") ?: "", o.str("name") ?: "", o.str("category") ?: "")
        }

    /** The last 4 hex characters of an advertised name, upper case; null when it has none. */
    fun suffix(advertisedName: String?): String? = advertisedName?.let { tail.find(it)?.value?.uppercase() }

    private fun generic(category: String?): String = "moq1 ${if (category == "band" || category == "ring") category else "device"}"

    /**
     * The friendly name of a device of the family (one that matched the spec's advertising rules):
     * its name in the map, else `moq1 band · XXXX` or `moq1 ring · XXXX` (by [category]), or
     * `moq1 device · XXXX` when the category is unknown. Null when the advertised name has no
     * 4-hex suffix. A slot with an empty suffix matches nothing.
     */
    fun friendlyName(advertisedName: String?, category: String? = null, rows: List<StandName> = table): String? {
        val s = suffix(advertisedName) ?: return null
        val known = rows.firstOrNull { it.suffix.isNotEmpty() && it.suffix.uppercase() == s }
        return known?.name ?: "${generic(category)} · $s"
    }

    /** What to show for a device of the family: its friendly name, or the generic name when the
     *  advertised name has no suffix. Never the advertised name itself. */
    fun displayName(advertisedName: String?, category: String? = null, rows: List<StandName> = table): String =
        friendlyName(advertisedName, category, rows) ?: generic(category)
}
