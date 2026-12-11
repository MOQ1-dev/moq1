package dev.moq1.whitelabel

/**
 * what the live heart-rate number shows. the first reading after a start takes about 30 s and the
 * answers before it carry 0 (the client keeps those as no reading), so while the link is up and
 * no value above 0 has come, it says it is measuring instead of showing a zero or a dash. with no
 * link: a dash.
 */
object LiveText {
    fun heartRate(bpm: Int?, linked: Boolean, measuring: String): String = when {
        bpm != null && bpm > 0 -> bpm.toString()
        linked -> measuring
        else -> "--"
    }
}
