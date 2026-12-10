package dev.moq1.whitelabel

/**
 * heart-rate zones as percentages of a maximum heart rate (the same five bands as the web app).
 * the maximum is an assumption of the template, not medical advice.
 */
object Zones {
    /** lower bound of zones 1 to 5, as a percentage of the maximum heart rate. */
    val LOWER_PERCENT = listOf(50, 60, 70, 80, 90)

    /** zones 0 (below zone 1) to 5. */
    const val COUNT = 6

    /** lowest heart rate (whole bpm) of zone 1 to 5. */
    fun lowerBound(zone: Int, maxHr: Int): Int = Math.round(maxHr * LOWER_PERCENT[zone - 1] / 100.0).toInt()

    /** 0 (below zone 1) to 5. */
    fun of(heartRate: Int, maxHr: Int): Int {
        var zone = 0
        for (z in 1..5) if (heartRate >= lowerBound(z, maxHr)) zone = z
        return zone
    }

    /** inclusive bpm range of zone 1 to 5 as a pair. */
    fun range(zone: Int, maxHr: Int): Pair<Int, Int> {
        val low = lowerBound(zone, maxHr)
        val high = if (zone == 5) maxHr else lowerBound(zone + 1, maxHr) - 1
        return low to high
    }
}

/** the workout on screen. `zoneMs` is the time in zones 0 to 5. */
data class WorkoutUi(
    val running: Boolean = false,
    val elapsedSec: Int = 0,
    val zone: Int? = null,
    val zoneMs: List<Long> = List(Zones.COUNT) { 0L },
)

/** "m:ss" or "h:mm:ss" for a number of seconds. */
fun formatElapsed(seconds: Int): String {
    val h = seconds / 3600
    val m = seconds % 3600 / 60
    val s = seconds % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}

/** minutes as "7h 20", with no words so it needs no translation. */
fun formatMinutes(minutes: Int): String = "${minutes / 60}h ${"%02d".format(minutes % 60)}"
