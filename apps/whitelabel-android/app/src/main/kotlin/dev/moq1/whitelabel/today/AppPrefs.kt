package dev.moq1.whitelabel.today

import android.content.Context

/** a tiny key-value store, text only: a test uses [MemoryStore], the app [PrefsStore]. */
interface KeyValueStore {
    fun get(key: String): String?

    fun put(key: String, value: String)

    fun remove(key: String)
}

class MemoryStore : KeyValueStore {
    private val map = HashMap<String, String>()

    override fun get(key: String): String? = map[key]

    override fun put(key: String, value: String) {
        map[key] = value
    }

    override fun remove(key: String) {
        map.remove(key)
    }
}

/** the app's settings, kept in android's shared preferences. they never leave the phone. */
class PrefsStore(context: Context) : KeyValueStore {
    private val prefs = context.applicationContext.getSharedPreferences(FILE, Context.MODE_PRIVATE)

    override fun get(key: String): String? = prefs.getString(key, null)

    override fun put(key: String, value: String) {
        prefs.edit().putString(key, value).apply()
    }

    override fun remove(key: String) {
        prefs.edit().remove(key).apply()
    }

    private companion object {
        const val FILE = "moq1_app"
    }
}

/** what the app keeps on the phone: the card order, the goals, the alert settings and whether the first-run card was seen. */
class AppPrefs(private val store: KeyValueStore) {
    fun cardOrder(default: List<CardId>): List<CardId> =
        CardOrder.merge(store.get(ORDER)?.split(',')?.filter { it.isNotEmpty() }, default)

    fun saveCardOrder(order: List<CardId>) = store.put(ORDER, order.joinToString(",") { it.id })

    fun goals(): Goals = GoalLogic.fromStored(read = store::get)

    fun saveGoals(goals: Goals) {
        for (field in GoalField.entries) store.put(field.key, field.clamp(goals[field]).toString())
    }

    /** "reset to the app's defaults": the stored goals are removed, so the defaults hold again. */
    fun resetGoals() {
        for (field in GoalField.entries) store.remove(field.key)
    }

    fun alerts(): AlertSettings {
        val d = AlertSettings()
        return AlertSettings(
            lowBatteryPct = store.get(LOW_BATTERY)?.toIntOrNull()?.let(AlertLogic::clampBattery) ?: d.lowBatteryPct,
            noDataHours = store.get(NO_DATA_HOURS)?.toIntOrNull()?.let(AlertLogic::clampHours) ?: d.noDataHours,
            notifications = store.get(NOTIFICATIONS) == "1",
        )
    }

    fun saveAlerts(settings: AlertSettings) {
        store.put(LOW_BATTERY, AlertLogic.clampBattery(settings.lowBatteryPct).toString())
        store.put(NO_DATA_HOURS, AlertLogic.clampHours(settings.noDataHours).toString())
        store.put(NOTIFICATIONS, if (settings.notifications) "1" else "0")
    }

    var onboardingSeen: Boolean
        get() = store.get(ONBOARDING) == "1"
        set(value) = store.put(ONBOARDING, if (value) "1" else "0")

    private companion object {
        const val ORDER = "today.order"
        const val LOW_BATTERY = "alerts.low_battery_pct"
        const val NO_DATA_HOURS = "alerts.no_data_hours"
        const val NOTIFICATIONS = "alerts.notifications"
        const val ONBOARDING = "onboarding.seen"
    }
}
