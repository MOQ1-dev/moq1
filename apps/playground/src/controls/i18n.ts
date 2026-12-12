// Every word of the device controls panel, in EN, PT-BR, ES and FR. English is the source: the other
// tables are typed against it, so a missing key is a type error. French uses typographic apostrophes
// and a no-break space before ":" and ";".

import type { Lang } from "../lang.ts";

const en = {
  heading: "device controls",
  close: "close the device controls",
  simulated: "simulated · not checked on a real device",
  touchHeading: "touch the device",
  single: "single tap",
  double: "double tap",
  long_press: "long press",
  wornHeading: "wearing",
  wornLabel: "worn",
  wornOn: "worn",
  wornOff: "not worn",
  held: "held by a fault: clear the fault first",
  vibHeading: "vibration and light",
  find: "app: find my device (vibrate)",
  blink: "app: blink",
  seenHeading: "what the app saw",
  seenNone: "nothing yet.",
  seenButton: "the app saw: {event}",
  seenNotWorn: "the app saw: not worn",
  explain:
    "a touch reaches the app as the spec's device_report button_event (vendor-doc, not checked on a real device). the spec has no double value, so a double tap is two single reports 250 ms apart.",
  refused: "the twin refused: {message}",
  noTwin: "the twin is not ready yet.",
};

export type Key = keyof typeof en;
type Table = Record<Key, string>;

const pt: Table = {
  heading: "controles do dispositivo",
  close: "fechar os controles do dispositivo",
  simulated: "simulado · não verificado em um dispositivo real",
  touchHeading: "tocar no dispositivo",
  single: "toque simples",
  double: "toque duplo",
  long_press: "toque longo",
  wornHeading: "uso",
  wornLabel: "no pulso",
  wornOn: "no pulso",
  wornOff: "fora do pulso",
  held: "mantido por uma falha: limpe a falha primeiro",
  vibHeading: "vibração e luz",
  find: "app: encontrar meu dispositivo (vibrar)",
  blink: "app: piscar",
  seenHeading: "o que o app viu",
  seenNone: "nada ainda.",
  seenButton: "o app viu: {event}",
  seenNotWorn: "o app viu: fora do pulso",
  explain:
    "um toque chega ao app como o button_event do device_report da especificação (vendor-doc, não verificado em um dispositivo real). a especificação não tem valor para duplo, então um toque duplo são dois relatórios simples com 250 ms de intervalo.",
  refused: "o gêmeo recusou: {message}",
  noTwin: "o gêmeo ainda não está pronto.",
};

const es: Table = {
  heading: "controles del dispositivo",
  close: "cerrar los controles del dispositivo",
  simulated: "simulado · no verificado en un dispositivo real",
  touchHeading: "tocar el dispositivo",
  single: "toque simple",
  double: "doble toque",
  long_press: "pulsación larga",
  wornHeading: "uso",
  wornLabel: "puesto",
  wornOn: "puesto",
  wornOff: "no puesto",
  held: "retenido por un fallo: quita el fallo primero",
  vibHeading: "vibración y luz",
  find: "app: buscar mi dispositivo (vibrar)",
  blink: "app: parpadear",
  seenHeading: "lo que vio la app",
  seenNone: "nada todavía.",
  seenButton: "la app vio: {event}",
  seenNotWorn: "la app vio: no puesto",
  explain:
    "un toque llega a la app como el button_event del device_report de la especificación (vendor-doc, no verificado en un dispositivo real). la especificación no tiene valor para doble, así que un doble toque son dos informes simples separados por 250 ms.",
  refused: "el gemelo lo rechazó: {message}",
  noTwin: "el gemelo aún no está listo.",
};

const fr: Table = {
  heading: "commandes de l’appareil",
  close: "fermer les commandes de l’appareil",
  simulated: "simulé · non vérifié sur un appareil réel",
  touchHeading: "toucher l’appareil",
  single: "tape simple",
  double: "double tape",
  long_press: "appui long",
  wornHeading: "port",
  wornLabel: "porté",
  wornOn: "porté",
  wornOff: "non porté",
  held: "retenu par une panne : retire la panne d’abord",
  vibHeading: "vibration et lumière",
  find: "app : trouver mon appareil (vibrer)",
  blink: "app : clignoter",
  seenHeading: "ce que l’app a vu",
  seenNone: "rien pour l’instant.",
  seenButton: "l’app a vu : {event}",
  seenNotWorn: "l’app a vu : non porté",
  explain:
    "un toucher arrive à l’app comme le button_event du device_report de la spécification (vendor-doc, non vérifié sur un appareil réel). la spécification n’a pas de valeur pour le double, donc une double tape fait deux rapports simples à 250 ms d’intervalle.",
  refused: "le jumeau a refusé : {message}",
  noTwin: "le jumeau n’est pas encore prêt.",
};

function frenchSpacing(table: Table): Table {
  const out = { ...table };
  for (const k of Object.keys(out) as Key[]) out[k] = out[k].replace(/ ([:;?!])/g, " $1");
  return out;
}

export const CONTROLS_TABLES: Record<Lang, Table> = { en, pt, es, fr: frenchSpacing(fr) };

export function ct(lang: Lang, key: Key, params?: Record<string, string | number>): string {
  let text = CONTROLS_TABLES[lang][key] ?? en[key];
  if (params) for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
  return text;
}
