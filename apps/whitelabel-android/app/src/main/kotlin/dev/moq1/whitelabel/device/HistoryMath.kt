package dev.moq1.whitelabel.device

/** what the activity card derives from the steps history's 15-minute slots. */
object ActivityMath {
    const val SLOT_MINUTES = 15

    /** a slot counts as exercise from this many steps: about 70 steps a minute, a purposeful walk (a MOQ1 choice, not a standard). */
    const val ACTIVE_SLOT_STEPS = 1_000

    /** minutes of exercise: 15 for each slot at or over [ACTIVE_SLOT_STEPS]. */
    fun exerciseMinutes(slotSteps: List<Int>): Int = slotSteps.count { it >= ACTIVE_SLOT_STEPS } * SLOT_MINUTES
}

/**
 * turns the temperature log's raw samples into degrees, by the rule the spec's field description
 * gives (one byte per sample: 0 to 128 is raw / 10 + 32 degrees C; 129 to 255 is (raw - 128) empty
 * slots in a row). the spec marks this scale `unknown`: only the vendor's own parser says so, and
 * no capture has confirmed it. the numbers are an estimate, not medical, and to be checked on the
 * real device.
 */
object TemperatureDecode {
    /** one entry per sample slot; null is an empty slot. */
    fun degrees(raw: ByteArray): List<Double?> {
        val out = ArrayList<Double?>()
        for (b in raw) {
            val v = b.toInt() and 0xFF
            if (v <= 128) out += v / 10.0 + 32.0 else repeat(v - 128) { out += null }
        }
        return out
    }

    /** the mean of the readings of a day and how many there are; null when the day has none. */
    fun day(dayOffset: Int, raw: ByteArray): TemperatureDay? {
        val readings = degrees(raw).filterNotNull()
        if (readings.isEmpty()) return null
        return TemperatureDay(dayOffset, readings.sum() / readings.size, readings.size)
    }
}
