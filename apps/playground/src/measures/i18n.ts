// Every word of the measurements panel, in EN, PT-BR, ES and FR. English is the source: the other
// tables are typed against it, so a missing key is a type error. Spec text (a measure's one-line
// summary, confidence tags, command names) stays as the spec has it. French uses typographic
// apostrophes and a no-break space before ":" and ";".

import type { Lang } from "../lang.ts";

const en = {
  heading: "measurements",
  close: "close the measurements panel",
  intro: "what this device can measure, from the spec: switch the automatic ones on or off on the twin and read them back.",
  docsLine: "every measure, per device: ",
  docsLink: "docs/measures.md",
  modeTwin: "twin: a switch writes to the twin in this browser, then reads the setting back.",
  modeReal: "real device: settings are read from the unit, nothing is written.",
  realReadOnly: "writing to a real device is not checked yet",
  disclaimer:
    "these numbers are estimates from a consumer wearable's light sensor; they are not a medical device and must not be used to diagnose or treat anything; builders who show them are responsible for the claims they make in their market.",
  tagEstimate: "estimate, not medical",
  tagMedical: "medical-grade",
  tagSensitive: "sensitive",
  verified: "verified",
  unverified: "unverified",
  confidence: "spec confidence: ",
  battery: "battery use: ",
  low: "low",
  medium: "medium",
  high: "high",
  missing: "documented by the maker, not yet in our spec",
  switchAria: "{name}: automatic measurement",
  switchOn: "on",
  switchOff: "off",
  intervalLabel: "every",
  intervalUnit: "min",
  intervalAria: "{name}: interval in minutes",
  reading: "reading...",
  writing: "writing...",
  readBack: "read back: {state}",
  readBackEvery: "read back: {state}, every {minutes} min",
  noAnswer: "no answer: nothing was changed.",
  notReady: "the twin is not ready yet.",
  hidden: "hidden, the unit says it does not have them: {names}",
  medicalHeading: "medical-grade estimates · off by default · builders switch them on",
  medicalNote: "the spec has no settings bytes for these yet, so there is no switch. they are listed so you know they exist.",
  empty: "no measures listed for this device.",
  name_heart_rate: "heart rate",
  name_spo2: "spo2",
  name_hrv: "hrv",
  name_stress: "stress",
  name_temperature: "temperature",
  name_lipids: "lipids",
  name_ecg: "ecg",
  name_menstruation: "menstrual cycle",
  name_steps: "steps",
  name_sleep: "sleep",
};

export type Key = keyof typeof en;
type Table = Record<Key, string>;

const pt: Table = {
  heading: "medidas",
  close: "fechar o painel de medidas",
  intro: "o que este dispositivo mede, segundo a especificação: ligue ou desligue as automáticas no gêmeo e leia de volta.",
  docsLine: "todas as medidas, por dispositivo: ",
  docsLink: "docs/measures.md",
  modeTwin: "gêmeo: um interruptor escreve no gêmeo neste navegador e depois lê a configuração de volta.",
  modeReal: "dispositivo real: as configurações são lidas da unidade, nada é escrito.",
  realReadOnly: "escrever em um dispositivo real ainda não foi verificado",
  disclaimer:
    "estes números são estimativas do sensor de luz de um wearable de consumo; não são um dispositivo médico e não devem ser usados para diagnosticar ou tratar nada; quem mostra esses números é responsável pelas afirmações que faz no seu mercado.",
  tagEstimate: "estimativa, não médica",
  tagMedical: "grau médico",
  tagSensitive: "sensível",
  verified: "verificado",
  unverified: "não verificado",
  confidence: "confiança na especificação: ",
  battery: "uso de bateria: ",
  low: "baixo",
  medium: "médio",
  high: "alto",
  missing: "documentado pelo fabricante, ainda não na nossa especificação",
  switchAria: "{name}: medição automática",
  switchOn: "ligada",
  switchOff: "desligada",
  intervalLabel: "a cada",
  intervalUnit: "min",
  intervalAria: "{name}: intervalo em minutos",
  reading: "lendo...",
  writing: "escrevendo...",
  readBack: "lido de volta: {state}",
  readBackEvery: "lido de volta: {state}, a cada {minutes} min",
  noAnswer: "sem resposta: nada foi alterado.",
  notReady: "o gêmeo ainda não está pronto.",
  hidden: "ocultas, a unidade diz que não as tem: {names}",
  medicalHeading: "estimativas de grau médico · desligadas por padrão · quem constrói as liga",
  medicalNote: "a especificação ainda não tem bytes de configuração para estas, então não há interruptor. elas aparecem para você saber que existem.",
  empty: "nenhuma medida listada para este dispositivo.",
  name_heart_rate: "frequência cardíaca",
  name_spo2: "spo2",
  name_hrv: "hrv",
  name_stress: "estresse",
  name_temperature: "temperatura",
  name_lipids: "lipídios",
  name_ecg: "ecg",
  name_menstruation: "ciclo menstrual",
  name_steps: "passos",
  name_sleep: "sono",
};

const es: Table = {
  heading: "medidas",
  close: "cerrar el panel de medidas",
  intro: "lo que mide este dispositivo, según la especificación: enciende o apaga las automáticas en el gemelo y léelas de vuelta.",
  docsLine: "todas las medidas, por dispositivo: ",
  docsLink: "docs/measures.md",
  modeTwin: "gemelo: un interruptor escribe en el gemelo de este navegador y luego lee el ajuste de vuelta.",
  modeReal: "dispositivo real: los ajustes se leen de la unidad, no se escribe nada.",
  realReadOnly: "escribir en un dispositivo real aún no está verificado",
  disclaimer:
    "estas cifras son estimaciones del sensor de luz de un wearable de consumo; no son un dispositivo médico y no deben usarse para diagnosticar ni tratar nada; quien las muestre es responsable de lo que afirme en su mercado.",
  tagEstimate: "estimación, no médica",
  tagMedical: "grado médico",
  tagSensitive: "sensible",
  verified: "verificado",
  unverified: "no verificado",
  confidence: "confianza en la especificación: ",
  battery: "uso de batería: ",
  low: "bajo",
  medium: "medio",
  high: "alto",
  missing: "documentado por el fabricante, aún no está en nuestra especificación",
  switchAria: "{name}: medición automática",
  switchOn: "encendida",
  switchOff: "apagada",
  intervalLabel: "cada",
  intervalUnit: "min",
  intervalAria: "{name}: intervalo en minutos",
  reading: "leyendo...",
  writing: "escribiendo...",
  readBack: "leído de vuelta: {state}",
  readBackEvery: "leído de vuelta: {state}, cada {minutes} min",
  noAnswer: "sin respuesta: no se cambió nada.",
  notReady: "el gemelo aún no está listo.",
  hidden: "ocultas, la unidad dice que no las tiene: {names}",
  medicalHeading: "estimaciones de grado médico · apagadas por defecto · quien construye las enciende",
  medicalNote: "la especificación aún no tiene bytes de ajuste para estas, así que no hay interruptor. se listan para que sepas que existen.",
  empty: "no hay medidas listadas para este dispositivo.",
  name_heart_rate: "frecuencia cardíaca",
  name_spo2: "spo2",
  name_hrv: "hrv",
  name_stress: "estrés",
  name_temperature: "temperatura",
  name_lipids: "lípidos",
  name_ecg: "ecg",
  name_menstruation: "ciclo menstrual",
  name_steps: "pasos",
  name_sleep: "sueño",
};

const fr: Table = {
  heading: "mesures",
  close: "fermer le panneau des mesures",
  intro: "ce que cet appareil mesure, d’après la spécification : active ou désactive les mesures automatiques sur le jumeau et relis-les.",
  docsLine: "toutes les mesures, par appareil : ",
  docsLink: "docs/measures.md",
  modeTwin: "jumeau : un interrupteur écrit sur le jumeau de ce navigateur, puis relit le réglage.",
  modeReal: "appareil réel : les réglages sont lus sur l’unité, rien n’est écrit.",
  realReadOnly: "l’écriture sur un appareil réel n’est pas encore vérifiée",
  disclaimer:
    "ces chiffres sont des estimations du capteur optique d’un objet connecté grand public ; ce n’est pas un dispositif médical et ils ne doivent servir ni à diagnostiquer ni à traiter quoi que ce soit ; les créateurs qui les affichent sont responsables de ce qu’ils affirment sur leur marché.",
  tagEstimate: "estimation, non médicale",
  tagMedical: "qualité médicale",
  tagSensitive: "sensible",
  verified: "vérifié",
  unverified: "non vérifié",
  confidence: "confiance dans la spécification : ",
  battery: "usage de la batterie : ",
  low: "faible",
  medium: "moyen",
  high: "élevé",
  missing: "documenté par le fabricant, pas encore dans notre spécification",
  switchAria: "{name} : mesure automatique",
  switchOn: "activée",
  switchOff: "désactivée",
  intervalLabel: "toutes les",
  intervalUnit: "min",
  intervalAria: "{name} : intervalle en minutes",
  reading: "lecture...",
  writing: "écriture...",
  readBack: "relu : {state}",
  readBackEvery: "relu : {state}, toutes les {minutes} min",
  noAnswer: "pas de réponse : rien n’a été modifié.",
  notReady: "le jumeau n’est pas encore prêt.",
  hidden: "masquées, l’unité dit qu’elle ne les a pas : {names}",
  medicalHeading: "estimations de qualité médicale · désactivées par défaut · les créateurs les activent",
  medicalNote: "la spécification n’a pas encore d’octets de réglage pour celles-ci, donc pas d’interrupteur. elles sont listées pour que tu saches qu’elles existent.",
  empty: "aucune mesure listée pour cet appareil.",
  name_heart_rate: "rythme cardiaque",
  name_spo2: "spo2",
  name_hrv: "hrv",
  name_stress: "stress",
  name_temperature: "température",
  name_lipids: "lipides",
  name_ecg: "ecg",
  name_menstruation: "cycle menstruel",
  name_steps: "pas",
  name_sleep: "sommeil",
};

/** French wants a no-break space before ":" and ";" (the page's own tables do the same). The
 *  disclaimer is kept exactly as it was written, so it is left alone. */
function frenchSpacing(table: Table): Table {
  const out = { ...table };
  for (const k of Object.keys(out) as Key[]) {
    if (k !== "disclaimer") out[k] = out[k].replace(/ ([:;?!])/g, " $1");
  }
  return out;
}

export const MEASURES_TABLES: Record<Lang, Table> = { en, pt, es, fr: frenchSpacing(fr) };

/** A word of the panel, with `{name}` style parameters filled in. */
export function mt(lang: Lang, key: Key, params?: Record<string, string | number>): string {
  let text = MEASURES_TABLES[lang][key] ?? en[key];
  if (params) for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
  return text;
}

/** The name of a measure: the table's word, else the key itself read as words (a key with no entry
 *  here is a measure this page does not give its own wording). */
export function measureName(lang: Lang, key: string): string {
  const word = `name_${key}` as Key;
  return word in en ? mt(lang, word) : key.replace(/_/g, " ");
}
