package dev.moq1.whitelabel.config

import org.json.JSONArray
import org.json.JSONObject

/** the look, after template defaults and the config's own choices (same keys as the studio). */
data class Style(
    val theme: String,
    val brand: String?,
    val accent: String?,
    val background: String,
    val font: String,
    val corners: String,
)

enum class Units { METRIC, IMPERIAL }

/**
 * the studio's `moq1.app.json` after resolution: every key left out has taken its template's
 * value. mirrors `resolve()` and `to_brand()` of `twin/appconfig.py`.
 */
data class ResolvedConfig(
    val template: String,
    val name: String,
    /** studio module ids; the order is the screen order. */
    val modules: List<String>,
    /** the app's feature modules (live, workouts, sleep, history, integrations), first module wins. */
    val features: List<String>,
    val style: Style,
    val device: String,
    val countries: List<String>,
    val platform: String,
    /** en, pt, es or fr, from the first country. */
    val language: String,
    /** privacy region of the first country, `unknown` without one. */
    val region: String,
    val units: Units,
    /** the maximum heart rate the workout zones are percentages of (an assumption, not advice). */
    val maxHr: Int,
    /**
     * the optional `medicalMeasures` flag of the config (default false): shows the measures that
     * look medical (blood pressure, blood sugar, lipids, ecg) and the sensitive menstruation
     * setting on the measurements screen. the builder who turns it on owns the claims.
     */
    val medicalMeasures: Boolean = false,
)

/** the resolution tables, read from `assets/rules.json` (generated from `twin/appconfig.py`). */
class ConfigRules(json: JSONObject) {
    val moduleIds: List<String> = strings(json.getJSONArray("module_ids"))
    val appFeatures: List<String> = strings(json.getJSONArray("app_features"))
    val imperialCountries: Set<String> = strings(json.getJSONArray("imperial_countries")).toSet()
    private val countries = json.getJSONObject("countries")
    private val nameKeys = json.getJSONObject("name_keys")
    private val featureOf = json.getJSONObject("feature_of")

    /** language and region of a studio country id. */
    fun country(id: String): Pair<String, String> {
        val pair = countries.getJSONArray(id)
        return pair.getString(0) to pair.getString(1)
    }

    fun nameKey(language: String): String = nameKeys.getString(language)

    /** the app feature a studio module belongs to, or null when the app has no module for it. */
    fun featureOf(module: String): String? =
        if (!featureOf.has(module) || featureOf.isNull(module)) null else featureOf.getString(module)
}

internal fun strings(array: JSONArray): List<String> = List(array.length()) { array.getString(it) }

object ConfigResolver {
    const val DEFAULT_MAX_HR = 190

    /** @param config the raw studio config; @param templates `assets/templates.json`. */
    fun resolve(config: JSONObject, templates: JSONObject, rules: ConfigRules): ResolvedConfig {
        val templateId = config.getString("template")
        val t = templates.getJSONObject(templateId)

        val tStyle = t.getJSONObject("style")
        val given = config.optJSONObject("style") ?: JSONObject()
        fun pick(key: String): String? {
            val source = if (given.has(key)) given else tStyle
            return if (source.isNull(key)) null else source.getString(key)
        }
        val style = Style(
            theme = pick("theme") ?: "clear",
            brand = pick("brand"),
            accent = pick("accent"),
            background = pick("background") ?: "plain",
            font = pick("font") ?: "inter",
            corners = pick("corners") ?: "rounded",
        )

        val countries = config.optJSONArray("countries")?.let { strings(it) } ?: emptyList()
        val (language, region) = if (countries.isEmpty()) "en" to "unknown" else rules.country(countries.first())

        val givenName = if (config.isNull("name")) "" else config.optString("name", "").trim()
        val name = givenName.ifEmpty { t.getJSONObject("app_name").getString(rules.nameKey(language)) }

        // a given list keeps its order (it is the screen order); a left-out one takes the
        // template's modules in the studio's fixed order
        val modules = if (config.has("modules")) {
            strings(config.getJSONArray("modules"))
        } else {
            val own = strings(t.getJSONArray("modules"))
            rules.moduleIds.filter { it in own }
        }

        // the config's order is the screen order; two studio modules on one feature: first wins
        val features = mutableListOf<String>()
        for (m in modules) {
            val f = rules.featureOf(m)
            if (f != null && f in rules.appFeatures && f !in features) features += f
        }
        if (features.isEmpty()) features += "live"

        val maxHr = if (t.isNull("max_hr")) DEFAULT_MAX_HR else t.getInt("max_hr")
        val units = if (countries.isNotEmpty() && countries.first() in rules.imperialCountries) Units.IMPERIAL else Units.METRIC

        return ResolvedConfig(
            template = templateId,
            name = name,
            modules = modules,
            features = features,
            style = style,
            device = config.getString("device"),
            countries = countries,
            platform = config.getString("platform"),
            language = language,
            region = region,
            units = units,
            maxHr = maxHr,
            medicalMeasures = config.optBoolean("medicalMeasures", false),
        )
    }
}
