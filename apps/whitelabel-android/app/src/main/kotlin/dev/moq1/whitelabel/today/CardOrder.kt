package dev.moq1.whitelabel.today

import dev.moq1.whitelabel.config.DeviceCapabilities

/** the cards of the today screen. [id] is what is stored. */
enum class CardId(val id: String) {
    ACTIVITY("activity"),
    SLEEP("sleep"),
    HEART("heart"),
    WORKOUTS("workouts"),
    TEMPERATURE("temperature"),
    SPO2("spo2"),
    ;

    companion object {
        /** the order of the cards when the config says nothing about them. */
        val DEFAULT_ORDER: List<CardId> = entries.toList()

        fun of(id: String): CardId? = entries.firstOrNull { it.id == id }
    }
}

object CardOrder {
    /** the card a studio module asks for; modules with no card (alerts, clients, ...) map to null. */
    private val CARD_OF_MODULE: Map<String, CardId> = mapOf(
        "hr" to CardId.HEART,
        "steps" to CardId.ACTIVITY,
        "goals" to CardId.ACTIVITY,
        "minutes" to CardId.ACTIVITY,
        "sleep" to CardId.SLEEP,
        "routine" to CardId.SLEEP,
        "workouts" to CardId.WORKOUTS,
        "zones" to CardId.WORKOUTS,
    )

    /**
     * the order a config gives: each card at the place of the first studio module that asks for it
     * (so the studio's arrows decide), then the cards no module asked for, in the default order.
     */
    fun fromModules(modules: List<String>): List<CardId> {
        val out = LinkedHashSet<CardId>()
        for (m in modules) CARD_OF_MODULE[m]?.let { out += it }
        for (c in CardId.DEFAULT_ORDER) out += c
        return out.toList()
    }

    /**
     * the order the user saved, kept as far as it still holds: unknown ids and repeats are dropped
     * and any card the saved list lacks (a new one) goes after the saved ones in [default] order.
     */
    fun merge(saved: List<String>?, default: List<CardId>): List<CardId> {
        if (saved == null) return default
        val out = LinkedHashSet<CardId>()
        for (s in saved) CardId.of(s)?.let { out += it }
        for (c in default) out += c
        return out.toList()
    }

    /** moves [card] by [delta] places (-1 up, 1 down); the list is returned unchanged at its ends. */
    fun move(order: List<CardId>, card: CardId, delta: Int): List<CardId> {
        val from = order.indexOf(card)
        if (from < 0) return order
        val to = from + delta
        if (to !in order.indices) return order
        val out = order.toMutableList()
        out.removeAt(from)
        out.add(to, card)
        return out
    }

    /**
     * moves [card] one place up or down among the cards that are shown ([visible]), so a tap always
     * changes what the user sees; hidden cards keep their places around it. unchanged at the ends.
     */
    fun moveAmongVisible(order: List<CardId>, visible: List<CardId>, card: CardId, delta: Int): List<CardId> {
        val at = visible.indexOf(card)
        val neighbour = visible.getOrNull(at + delta) ?: return order
        if (at < 0) return order
        val out = order.toMutableList()
        out.remove(card)
        val target = out.indexOf(neighbour)
        out.add(if (delta > 0) target + 1 else target, card)
        return out
    }

    /** the capabilities a card needs (any one of them); empty means the card needs the app's workouts feature instead. */
    fun needs(card: CardId): List<String> = when (card) {
        CardId.ACTIVITY -> listOf("steps_history", "live_activity")
        CardId.SLEEP -> listOf("sleep_history")
        CardId.HEART -> listOf("heart_rate_history", "live_heart_rate")
        CardId.WORKOUTS -> listOf("live_heart_rate")
        CardId.TEMPERATURE -> listOf("temperature")
        CardId.SPO2 -> listOf("spo2_history")
    }

    /**
     * the cards to show, in [order]: a card is shown when the device has any capability it needs. the
     * workouts card also needs the workouts feature ([workoutsEnabled]); temperature only shows on a
     * device that has temperature, never as an empty card on one that has not.
     */
    fun visible(order: List<CardId>, caps: DeviceCapabilities, workoutsEnabled: Boolean): List<CardId> =
        order.filter { card ->
            needs(card).any { caps.has(it) } && (card != CardId.WORKOUTS || workoutsEnabled)
        }

    /** the capabilities whose data the card shows: its confidence is the lowest of these. */
    fun relies(card: CardId): List<String> = when (card) {
        CardId.ACTIVITY -> listOf("steps_history")
        CardId.SLEEP -> listOf("sleep_history")
        CardId.HEART -> listOf("heart_rate_history")
        CardId.WORKOUTS -> listOf("live_heart_rate")
        CardId.TEMPERATURE -> listOf("temperature")
        CardId.SPO2 -> listOf("spo2_history")
    }

    /** true when everything the card shows rests on capabilities verified on a real device; else it says "to be checked". */
    fun verified(card: CardId, caps: DeviceCapabilities): Boolean =
        relies(card).all { caps.has(it) && caps.confidence(it) == "verified" }
}
