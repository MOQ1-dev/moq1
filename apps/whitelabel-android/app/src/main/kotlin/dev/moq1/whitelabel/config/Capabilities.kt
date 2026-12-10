package dev.moq1.whitelabel.config

import dev.moq1.sdk.Moq1Sdk

/**
 * what a device can do, by capability id (time_sync, battery, live_heart_rate, sleep_history, ...),
 * from the SDK's registry, which is generated from the specs. `confidence` is the lowest
 * confidence among the spec entries the capability relies on.
 */
class DeviceCapabilities(private val map: Map<String, Pair<Boolean, String>>) {
    fun has(id: String): Boolean = map[id]?.first == true

    fun confidence(id: String): String? = map[id]?.second

    /** true when nothing the app relies on has been verified on a real device. */
    fun unverified(id: String): Boolean = has(id) && confidence(id) != "verified"

    companion object {
        /** every capability missing: used when a device is not in the table. */
        val NONE = DeviceCapabilities(emptyMap())

        /** the capabilities of a device in the SDK's registry; none when the registry does not know it. */
        fun fromSdk(device: String): DeviceCapabilities {
            if (device !in Moq1Sdk.deviceIds) return NONE
            return DeviceCapabilities(Moq1Sdk.capabilities(device).mapValues { (_, c) -> c.available to c.confidence })
        }
    }
}

/** a feature module that is not shown, and which capabilities the device lacks for it. */
data class HiddenFeature(val feature: String, val missing: List<String>)

data class Gated(val enabled: List<String>, val hidden: List<HiddenFeature>)

/** what each feature module needs from the device (the same lists as the web app's modules). */
object FeatureNeeds {
    val REQUIRES: Map<String, List<String>> = mapOf(
        "live" to listOf("live_heart_rate"),
        "workouts" to listOf("live_heart_rate"),
        "sleep" to listOf("sleep_history"),
        "history" to emptyList(),
        "integrations" to emptyList(),
    )

    /** the brand's features, in order, split into those the device supports and those it lacks. */
    fun gate(features: List<String>, caps: DeviceCapabilities): Gated {
        val enabled = mutableListOf<String>()
        val hidden = mutableListOf<HiddenFeature>()
        for (f in features) {
            val missing = (REQUIRES[f] ?: emptyList()).filterNot { caps.has(it) }
            if (missing.isEmpty()) enabled += f else hidden += HiddenFeature(f, missing)
        }
        return Gated(enabled, hidden)
    }
}
