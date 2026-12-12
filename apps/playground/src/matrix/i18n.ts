// Every word of the capability list, in EN, PT-BR, ES and FR. English is the source: the other tables
// are typed against it, so a missing key is a type error. The capability id and the confidence word
// are shown as the spec has them, in every language. French uses typographic apostrophes and a
// no-break space before ":" and ";".

import type { CapabilityId } from "@moq1/sdk";
import type { Lang } from "../lang.ts";

const en = {
  heading: "what this device can do",
  close: "close the capability list",
  intro: "every capability of the catalogue, for this device, by how far the spec is checked.",
  summary: "{verified} checked · {toCheck} to check · {absent} not on this device",
  groupVerified: "checked on a real device",
  groupToCheck: "to be checked on the real device",
  groupAbsent: "not on this device",
  chipVerified: "checked",
  chipAbsent: "not here",
  empty: "nothing in this group.",
  tagEstimate: "estimate, not medical",
  tagMedical: "medical-grade",
  tagSensitive: "sensitive",
  disclaimer:
    "these numbers are estimates from a consumer wearable's light sensor; they are not a medical device and must not be used to diagnose or treat anything; builders who show them are responsible for the claims they make in their market.",
  specLine: "the bytes and fields of every command: ",
  specLink: "the spec page on github",
  cap_time_sync: "set the clock",
  cap_battery: "battery level",
  cap_battery_report: "battery changes it reports itself",
  cap_firmware_version: "firmware version",
  cap_hardware_version: "hardware version",
  cap_find_device: "make the device signal",
  cap_live_heart_rate: "live heart rate",
  cap_live_spo2: "live SpO2",
  cap_live_hrv: "live HRV",
  cap_live_activity: "live steps, calories and distance",
  cap_steps_history: "steps history",
  cap_heart_rate_history: "heart rate log",
  cap_hrv_history: "HRV log",
  cap_sleep_history: "sleep log",
  cap_spo2_history: "SpO2 log",
  cap_temperature: "temperature readings",
  cap_live_temperature: "live skin temperature",
  cap_touch_control: "touch and gesture control",
  cap_spo2_settings: "automatic SpO2 switch",
  cap_stress_settings: "automatic stress switch",
  cap_hrv_settings: "automatic HRV switch",
  cap_stress_history: "stress log",
  cap_live_stress: "live stress",
  cap_goals: "daily goals",
  cap_user_profile: "wearer profile",
  cap_today_summary: "today's totals",
  cap_menstruation_settings: "menstrual cycle settings",
};

export type Key = keyof typeof en;
type Table = Record<Key, string>;

const pt: Table = {
  heading: "o que este dispositivo faz",
  close: "fechar a lista de capacidades",
  intro: "todas as capacidades do catálogo, para este dispositivo, segundo o quanto a especificação foi verificada.",
  summary: "{verified} verificadas · {toCheck} a verificar · {absent} ausentes neste dispositivo",
  groupVerified: "verificado em um dispositivo real",
  groupToCheck: "a verificar no dispositivo real",
  groupAbsent: "não existe neste dispositivo",
  chipVerified: "verificado",
  chipAbsent: "ausente",
  empty: "nada neste grupo.",
  tagEstimate: "estimativa, não médica",
  tagMedical: "grau médico",
  tagSensitive: "sensível",
  disclaimer:
    "estes números são estimativas do sensor de luz de um wearable de consumo; não são um dispositivo médico e não devem ser usados para diagnosticar ou tratar nada; quem mostra esses números é responsável pelas afirmações que faz no seu mercado.",
  specLine: "os bytes e campos de cada comando: ",
  specLink: "a página da especificação no github",
  cap_time_sync: "acertar o relógio",
  cap_battery: "nível da bateria",
  cap_battery_report: "mudanças de bateria que ele avisa sozinho",
  cap_firmware_version: "versão do firmware",
  cap_hardware_version: "versão do hardware",
  cap_find_device: "fazer o dispositivo sinalizar",
  cap_live_heart_rate: "frequência cardíaca ao vivo",
  cap_live_spo2: "SpO2 ao vivo",
  cap_live_hrv: "HRV ao vivo",
  cap_live_activity: "passos, calorias e distância ao vivo",
  cap_steps_history: "histórico de passos",
  cap_heart_rate_history: "registro de frequência cardíaca",
  cap_hrv_history: "registro de HRV",
  cap_sleep_history: "registro de sono",
  cap_spo2_history: "registro de SpO2",
  cap_temperature: "leituras de temperatura",
  cap_live_temperature: "temperatura da pele ao vivo",
  cap_touch_control: "controle por toque e gesto",
  cap_spo2_settings: "interruptor automático de SpO2",
  cap_stress_settings: "interruptor automático de estresse",
  cap_hrv_settings: "interruptor automático de HRV",
  cap_stress_history: "registro de estresse",
  cap_live_stress: "estresse ao vivo",
  cap_goals: "metas diárias",
  cap_user_profile: "perfil de quem usa",
  cap_today_summary: "totais de hoje",
  cap_menstruation_settings: "ajustes do ciclo menstrual",
};

const es: Table = {
  heading: "lo que este dispositivo puede hacer",
  close: "cerrar la lista de capacidades",
  intro: "todas las capacidades del catálogo, para este dispositivo, según cuánto está verificada la especificación.",
  summary: "{verified} verificadas · {toCheck} por verificar · {absent} ausentes en este dispositivo",
  groupVerified: "verificado en un dispositivo real",
  groupToCheck: "por verificar en el dispositivo real",
  groupAbsent: "no está en este dispositivo",
  chipVerified: "verificado",
  chipAbsent: "ausente",
  empty: "nada en este grupo.",
  tagEstimate: "estimación, no médica",
  tagMedical: "grado médico",
  tagSensitive: "sensible",
  disclaimer:
    "estas cifras son estimaciones del sensor de luz de un wearable de consumo; no son un dispositivo médico y no deben usarse para diagnosticar ni tratar nada; quien las muestre es responsable de lo que afirme en su mercado.",
  specLine: "los bytes y campos de cada comando: ",
  specLink: "la página de la especificación en github",
  cap_time_sync: "poner el reloj en hora",
  cap_battery: "nivel de batería",
  cap_battery_report: "cambios de batería que avisa por sí solo",
  cap_firmware_version: "versión del firmware",
  cap_hardware_version: "versión del hardware",
  cap_find_device: "hacer que el dispositivo avise",
  cap_live_heart_rate: "frecuencia cardíaca en vivo",
  cap_live_spo2: "SpO2 en vivo",
  cap_live_hrv: "HRV en vivo",
  cap_live_activity: "pasos, calorías y distancia en vivo",
  cap_steps_history: "historial de pasos",
  cap_heart_rate_history: "registro de frecuencia cardíaca",
  cap_hrv_history: "registro de HRV",
  cap_sleep_history: "registro de sueño",
  cap_spo2_history: "registro de SpO2",
  cap_temperature: "lecturas de temperatura",
  cap_live_temperature: "temperatura de la piel en vivo",
  cap_touch_control: "control por toque y gesto",
  cap_spo2_settings: "interruptor automático de SpO2",
  cap_stress_settings: "interruptor automático de estrés",
  cap_hrv_settings: "interruptor automático de HRV",
  cap_stress_history: "registro de estrés",
  cap_live_stress: "estrés en vivo",
  cap_goals: "metas diarias",
  cap_user_profile: "perfil de quien lo lleva",
  cap_today_summary: "totales de hoy",
  cap_menstruation_settings: "ajustes del ciclo menstrual",
};

const fr: Table = {
  heading: "ce que cet appareil sait faire",
  close: "fermer la liste des capacités",
  intro: "toutes les capacités du catalogue, pour cet appareil, selon le degré de vérification de la spécification.",
  summary: "{verified} vérifiées · {toCheck} à vérifier · {absent} absentes de cet appareil",
  groupVerified: "vérifié sur un appareil réel",
  groupToCheck: "à vérifier sur l’appareil réel",
  groupAbsent: "absent de cet appareil",
  chipVerified: "vérifié",
  chipAbsent: "absent",
  empty: "rien dans ce groupe.",
  tagEstimate: "estimation, non médicale",
  tagMedical: "qualité médicale",
  tagSensitive: "sensible",
  disclaimer:
    "ces chiffres sont des estimations du capteur optique d’un objet connecté grand public ; ce n’est pas un dispositif médical et ils ne doivent servir ni à diagnostiquer ni à traiter quoi que ce soit ; les créateurs qui les affichent sont responsables de ce qu’ils affirment sur leur marché.",
  specLine: "les octets et champs de chaque commande : ",
  specLink: "la page de la spécification sur github",
  cap_time_sync: "régler l’horloge",
  cap_battery: "niveau de batterie",
  cap_battery_report: "changements de batterie signalés seuls",
  cap_firmware_version: "version du firmware",
  cap_hardware_version: "version du matériel",
  cap_find_device: "faire signaler l’appareil",
  cap_live_heart_rate: "rythme cardiaque en direct",
  cap_live_spo2: "SpO2 en direct",
  cap_live_hrv: "HRV en direct",
  cap_live_activity: "pas, calories et distance en direct",
  cap_steps_history: "historique des pas",
  cap_heart_rate_history: "journal du rythme cardiaque",
  cap_hrv_history: "journal de la HRV",
  cap_sleep_history: "journal du sommeil",
  cap_spo2_history: "journal de la SpO2",
  cap_temperature: "mesures de température",
  cap_live_temperature: "température de la peau en direct",
  cap_touch_control: "commande par toucher et geste",
  cap_spo2_settings: "interrupteur automatique de la SpO2",
  cap_stress_settings: "interrupteur automatique du stress",
  cap_hrv_settings: "interrupteur automatique de la HRV",
  cap_stress_history: "journal du stress",
  cap_live_stress: "stress en direct",
  cap_goals: "objectifs du jour",
  cap_user_profile: "profil de la personne",
  cap_today_summary: "totaux du jour",
  cap_menstruation_settings: "réglages du cycle menstruel",
};

/** French wants a no-break space before ":" and ";" (the page's own tables do the same). The
 *  disclaimer is kept exactly as it was written, so it is left alone. */
function frenchSpacing(table: Table): Table {
  const out = { ...table };
  for (const k of Object.keys(out) as Key[]) {
    if (k !== "disclaimer") out[k] = out[k].replace(/ ([:;?!])/g, " $1");
  }
  return out;
}

export const MATRIX_TABLES: Record<Lang, Table> = { en, pt, es, fr: frenchSpacing(fr) };

/** A word of the panel, with `{name}` style parameters filled in. */
export function xt(lang: Lang, key: Key, params?: Record<string, string | number>): string {
  let text = MATRIX_TABLES[lang][key] ?? en[key];
  if (params) for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
  return text;
}

/** The plain-words name of a capability; an id with no entry is shown as its id read as words. */
export function capName(lang: Lang, id: CapabilityId): string {
  const word = `cap_${id}` as Key;
  return word in en ? xt(lang, word) : id.replace(/_/g, " ");
}
