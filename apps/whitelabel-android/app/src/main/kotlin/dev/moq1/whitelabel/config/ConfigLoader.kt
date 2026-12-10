package dev.moq1.whitelabel.config

import android.content.Context
import org.json.JSONObject

/** the app's configuration, read once at start from `assets/`. */
data class AppSetup(val config: ResolvedConfig, val capabilities: DeviceCapabilities)

object ConfigLoader {
    const val CONFIG_FILE = "moq1.app.json"
    const val TEMPLATES_FILE = "templates.json"
    const val RULES_FILE = "rules.json"

    /** [read] returns the text of an asset by name; the android side reads from `assets/`. */
    fun load(read: (String) -> String): AppSetup {
        val rules = ConfigRules(JSONObject(read(RULES_FILE)))
        val config = ConfigResolver.resolve(JSONObject(read(CONFIG_FILE)), JSONObject(read(TEMPLATES_FILE)), rules)
        return AppSetup(config, DeviceCapabilities.fromSdk(config.device))
    }

    fun load(context: Context): AppSetup =
        load { name -> context.assets.open(name).bufferedReader(Charsets.UTF_8).use { it.readText() } }
}
