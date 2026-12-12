// UI strings of the scores in the four app languages. English is the source; if a translation
// differs, English wins. Same table as twin/analytics/strings.py; the golden vectors hold it so a
// test fails if this port drifts. All lowercase (the house style), in every language.

export const SCORE_LANGUAGES = ["en", "pt-BR", "es", "fr"] as const;
export type ScoreLanguage = (typeof SCORE_LANGUAGES)[number];

export const SCORE_STRINGS: Record<ScoreLanguage, Record<string, string>> = {
  en: {
    recovery: "recovery",
    effort: "effort",
    rest: "rest",
    "recovery.about": "how recovered you look this morning, against your own normal",
    "effort.about": "how hard your heart worked today",
    "rest.about": "how restorative last night was",
    "tier.calibrating": "calibrating",
    "tier.building": "building",
    "tier.solid": "solid",
    "tier.calibrating.about": "fewer than 3 days of your data so far",
    "tier.building.about": "3 to 13 days of your data so far",
    "tier.solid.about": "14 or more days of your data",
    not_possible: "not possible from this data",
    estimate: "estimate, not medical",
    disclaimer:
      "an approximation from a consumer wearable, not a clinical measure. " +
      "it does not diagnose, treat or prevent any condition.",
  },
  "pt-BR": {
    recovery: "recuperação",
    effort: "esforço",
    rest: "descanso",
    "recovery.about": "o quanto você parece recuperado hoje de manhã, comparado ao seu normal",
    "effort.about": "o quanto seu coração trabalhou hoje",
    "rest.about": "o quanto a noite passada foi reparadora",
    "tier.calibrating": "calibrando",
    "tier.building": "em formação",
    "tier.solid": "sólido",
    "tier.calibrating.about": "menos de 3 dias dos seus dados até agora",
    "tier.building.about": "de 3 a 13 dias dos seus dados até agora",
    "tier.solid.about": "14 dias ou mais dos seus dados",
    not_possible: "não é possível com estes dados",
    estimate: "estimativa, não é medida médica",
    disclaimer:
      "uma aproximação feita por um wearable de consumo, não uma medida clínica. " +
      "não diagnostica, não trata e não previne nenhuma condição.",
  },
  es: {
    recovery: "recuperación",
    effort: "esfuerzo",
    rest: "descanso",
    "recovery.about": "cuánto pareces recuperado esta mañana, frente a tu propio normal",
    "effort.about": "cuánto trabajó hoy tu corazón",
    "rest.about": "cuán reparadora fue la noche pasada",
    "tier.calibrating": "calibrando",
    "tier.building": "en construcción",
    "tier.solid": "sólido",
    "tier.calibrating.about": "menos de 3 días de tus datos hasta ahora",
    "tier.building.about": "de 3 a 13 días de tus datos hasta ahora",
    "tier.solid.about": "14 días o más de tus datos",
    not_possible: "no es posible con estos datos",
    estimate: "estimación, no es una medida médica",
    disclaimer:
      "una aproximación de un wearable de consumo, no una medida clínica. " +
      "no diagnostica, no trata ni previene ninguna condición.",
  },
  fr: {
    recovery: "récupération",
    effort: "effort",
    rest: "repos",
    "recovery.about": "à quel point vous semblez récupéré ce matin, par rapport à votre normale",
    "effort.about": "à quel point votre cœur a travaillé aujourd’hui",
    "rest.about": "à quel point la nuit dernière a été réparatrice",
    "tier.calibrating": "calibrage",
    "tier.building": "en construction",
    "tier.solid": "solide",
    "tier.calibrating.about": "moins de 3 jours de vos données pour l’instant",
    "tier.building.about": "de 3 à 13 jours de vos données pour l’instant",
    "tier.solid.about": "14 jours ou plus de vos données",
    not_possible: "impossible avec ces données",
    estimate: "estimation, pas une mesure médicale",
    disclaimer:
      "une approximation issue d’un objet connecté grand public, pas une mesure " +
      "clinique. elle ne diagnostique, ne traite ni ne prévient aucune maladie.",
  },
};

/** One string in a language; falls back to English for an unknown language or key. */
export function scoreString(lang: string, key: string): string {
  const table = (SCORE_STRINGS as Record<string, Record<string, string> | undefined>)[lang];
  return table?.[key] ?? (SCORE_STRINGS.en[key] as string);
}
