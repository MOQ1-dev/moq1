// UI strings of the scores in the four app languages. English is the source: if a translation differs,
// English wins. Hand-written port of twin/analytics/strings.py; the golden vectors hold the same table
// so a test fails if this one drifts. All lowercase (the house style), in every language.
package dev.moq1.sdk.analytics

object ScoreStrings {
    val languages: List<String> = listOf("en", "pt-BR", "es", "fr")

    val table: Map<String, Map<String, String>> =
        mapOf(
            "en" to
                mapOf(
                    "recovery" to "recovery",
                    "effort" to "effort",
                    "rest" to "rest",
                    "recovery.about" to "how recovered you look this morning, against your own normal",
                    "effort.about" to "how hard your heart worked today",
                    "rest.about" to "how restorative last night was",
                    "tier.calibrating" to "calibrating",
                    "tier.building" to "building",
                    "tier.solid" to "solid",
                    "tier.calibrating.about" to "fewer than 3 days of your data so far",
                    "tier.building.about" to "3 to 13 days of your data so far",
                    "tier.solid.about" to "14 or more days of your data",
                    "not_possible" to "not possible from this data",
                    "estimate" to "estimate, not medical",
                    "disclaimer" to
                        "an approximation from a consumer wearable, not a clinical measure. " +
                        "it does not diagnose, treat or prevent any condition.",
                ),
            "pt-BR" to
                mapOf(
                    "recovery" to "recuperação",
                    "effort" to "esforço",
                    "rest" to "descanso",
                    "recovery.about" to "o quanto você parece recuperado hoje de manhã, comparado ao seu normal",
                    "effort.about" to "o quanto seu coração trabalhou hoje",
                    "rest.about" to "o quanto a noite passada foi reparadora",
                    "tier.calibrating" to "calibrando",
                    "tier.building" to "em formação",
                    "tier.solid" to "sólido",
                    "tier.calibrating.about" to "menos de 3 dias dos seus dados até agora",
                    "tier.building.about" to "de 3 a 13 dias dos seus dados até agora",
                    "tier.solid.about" to "14 dias ou mais dos seus dados",
                    "not_possible" to "não é possível com estes dados",
                    "estimate" to "estimativa, não é medida médica",
                    "disclaimer" to
                        "uma aproximação feita por um wearable de consumo, não uma medida clínica. " +
                        "não diagnostica, não trata e não previne nenhuma condição.",
                ),
            "es" to
                mapOf(
                    "recovery" to "recuperación",
                    "effort" to "esfuerzo",
                    "rest" to "descanso",
                    "recovery.about" to "cuánto pareces recuperado esta mañana, frente a tu propio normal",
                    "effort.about" to "cuánto trabajó hoy tu corazón",
                    "rest.about" to "cuán reparadora fue la noche pasada",
                    "tier.calibrating" to "calibrando",
                    "tier.building" to "en construcción",
                    "tier.solid" to "sólido",
                    "tier.calibrating.about" to "menos de 3 días de tus datos hasta ahora",
                    "tier.building.about" to "de 3 a 13 días de tus datos hasta ahora",
                    "tier.solid.about" to "14 días o más de tus datos",
                    "not_possible" to "no es posible con estos datos",
                    "estimate" to "estimación, no es una medida médica",
                    "disclaimer" to
                        "una aproximación de un wearable de consumo, no una medida clínica. " +
                        "no diagnostica, no trata ni previene ninguna condición.",
                ),
            "fr" to
                mapOf(
                    "recovery" to "récupération",
                    "effort" to "effort",
                    "rest" to "repos",
                    "recovery.about" to "à quel point vous semblez récupéré ce matin, par rapport à votre normale",
                    "effort.about" to "à quel point votre cœur a travaillé aujourd’hui",
                    "rest.about" to "à quel point la nuit dernière a été réparatrice",
                    "tier.calibrating" to "calibrage",
                    "tier.building" to "en construction",
                    "tier.solid" to "solide",
                    "tier.calibrating.about" to "moins de 3 jours de vos données pour l’instant",
                    "tier.building.about" to "de 3 à 13 jours de vos données pour l’instant",
                    "tier.solid.about" to "14 jours ou plus de vos données",
                    "not_possible" to "impossible avec ces données",
                    "estimate" to "estimation, pas une mesure médicale",
                    "disclaimer" to
                        "une approximation issue d’un objet connecté grand public, pas une mesure " +
                        "clinique. elle ne diagnostique, ne traite ni ne prévient aucune maladie.",
                ),
        )

    /** The text for `key` in `lang`; English when the language or the key is missing. */
    fun get(lang: String, key: String): String? = table[lang]?.get(key) ?: table.getValue("en")[key]
}
