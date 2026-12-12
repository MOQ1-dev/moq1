package dev.moq1.whitelabel.today

/** what an alert is about. none of them is ever dropped silently: each shows on the today screen while it holds. */
enum class AlertKind { LOW_BATTERY, NO_DATA, NOT_WORN, LINK_LOST }

/** one alert. [value] carries the number the text needs: the battery level, or the hours without data. */
data class Alert(val kind: AlertKind, val value: Int? = null)

/** what the user chose in settings. [notifications] only ever turns on after android's permission was given. */
data class AlertSettings(
    val lowBatteryPct: Int = DEFAULT_LOW_BATTERY_PCT,
    val noDataHours: Int = DEFAULT_NO_DATA_HOURS,
    val notifications: Boolean = false,
) {
    companion object {
        const val DEFAULT_LOW_BATTERY_PCT = 20
        const val DEFAULT_NO_DATA_HOURS = 12
        val BATTERY_RANGE = 5..50
        val HOURS_RANGE = 1..48
    }
}

/** what the alert logic looks at: a plain snapshot, so it can be tested without a device. */
data class AlertState(
    /** the last battery level read, null when none was. */
    val battery: Int? = null,
    val charging: Boolean? = null,
    /** when the app last got any data from the device (a reading or a history), null when it never did. */
    val lastDataAtMs: Long? = null,
    /** the device answered a live start with "not worn" (the realtime error code of the spec) and has not given a value since. */
    val notWorn: Boolean = false,
    /** the link to the device was lost and has not come back. */
    val linkLost: Boolean = false,
)

object AlertLogic {
    private const val HOUR_MS = 3_600_000L

    /**
     * the alerts that hold at [nowMs], most urgent first: link lost, not worn, low battery, no data.
     *
     * - low battery: the level is at or under the threshold and the device is not charging.
     * - no data: the last data is at least [AlertSettings.noDataHours] old. an app that has never had
     *   any data has nothing to be late: the link alert covers a link that never came up.
     * - not worn and link lost: as the state says.
     */
    fun evaluate(state: AlertState, settings: AlertSettings, nowMs: Long): List<Alert> {
        val out = ArrayList<Alert>()
        if (state.linkLost) out += Alert(AlertKind.LINK_LOST)
        if (state.notWorn) out += Alert(AlertKind.NOT_WORN)
        val level = state.battery
        if (level != null && state.charging != true && level <= settings.lowBatteryPct) {
            out += Alert(AlertKind.LOW_BATTERY, level)
        }
        val last = state.lastDataAtMs
        if (last != null) {
            val hours = ((nowMs - last) / HOUR_MS).toInt()
            if (hours >= settings.noDataHours) out += Alert(AlertKind.NO_DATA, hours)
        }
        return out
    }

    /** the alerts of [now] whose kind was not active in [before]: the ones worth a notification (no repeat while one holds). */
    fun newlyRaised(before: Set<AlertKind>, now: List<Alert>): List<Alert> = now.filter { it.kind !in before }

    fun clampBattery(value: Int): Int = value.coerceIn(AlertSettings.BATTERY_RANGE)

    fun clampHours(value: Int): Int = value.coerceIn(AlertSettings.HOURS_RANGE)
}
