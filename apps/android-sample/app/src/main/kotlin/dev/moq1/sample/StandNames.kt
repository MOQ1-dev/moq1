package dev.moq1.sample

/**
 * friendly names for the stand's real devices. the advertised name of a real unit ends in 4 hex
 * digits; the part before them is a maker model code that is never shown, so the sample shows the
 * friendly name instead. the rows are copied from stand/names.json (one `Row(suffix, name)` per
 * line: a python test compares them with that file). an empty suffix is a slot to fill in later and
 * matches nothing. a device of the family that is not listed shows as `moq1 band · XXXX`,
 * `moq1 ring · XXXX` or `moq1 device · XXXX`.
 */
object StandNames {
    data class Row(val suffix: String, val name: String)

    val ROWS = listOf(
        Row("AD96", "moq1 band 1"),
        Row("", "moq1 band 2"),
        Row("B65A", "moq1 ring 1"),
        Row("35D2", "moq1 ring 2"),
    )

    private val tail = Regex("[0-9a-fA-F]{4}$")

    private fun generic(category: String?) = "moq1 ${if (category == "band" || category == "ring") category else "device"}"

    /** what to show for a device of the family: its friendly name, never its advertised name. */
    fun displayName(advertisedName: String?, category: String?): String {
        val suffix = advertisedName?.let { tail.find(it)?.value?.uppercase() } ?: return generic(category)
        val known = ROWS.firstOrNull { it.suffix.isNotEmpty() && it.suffix == suffix }
        return known?.name ?: "${generic(category)} · $suffix"
    }
}
