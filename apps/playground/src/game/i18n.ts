// Every word of the tap game, in EN, PT-BR, ES and FR. English is the source: the other tables are
// typed against it, so a missing key is a type error. All lowercase (capitals only for BPM and MOQ1).
// French gets a no-break space before ":" and ";".

import type { Lang } from "../lang.ts";

const en = {
  heading: "tap game",
  close: "close the tap game",
  intro: "tap with the beat for {seconds} seconds at {bpm} BPM. perfect is 3 points, good is 1.",
  start: "start",
  again: "play again",
  tap: "tap the device",
  tapIdle: "you can try the tap now: nothing counts until a round starts.",
  tapReal: "or tap your real unit.",
  score: "score",
  time: "time",
  combo: "combo",
  seconds: "s",
  countdown: "get ready: {n}",
  beat: "beat {n}/{total}",
  waiting: "wait for the beat",
  perfect: "perfect",
  good: "good",
  miss: "miss",
  early: "early",
  late: "late",
  resultHeading: "round over",
  rScore: "score: {n}",
  rCounts: "perfect {p} · good {g} · miss {m}",
  rMissedBeats: "beats with no tap: {n}",
  rAccuracy: "accuracy: {n}%",
  rCombo: "best combo: {n}",
  rBest: "best score this visit: {n}",
  path: "each tap goes through the spec's bytes: device_report button_event (spec confidence: vendor-doc).",
  srcNone: "no tap yet.",
  srcTwin: "last tap: simulated, from the twin in this browser.",
  srcReal: "last tap: from the real unit. to be checked on the real device: touch reports are not verified yet.",
  realNote: "a connected real unit counts too, to be checked on the real device: touch reports are not verified yet.",
  notReady: "the twin is not ready: that tap was not sent.",
  sendFail: "the twin did not take the tap: {why}",
};

export type Key = keyof typeof en;
type Table = Record<Key, string>;

const pt: Table = {
  heading: "jogo de toques",
  close: "fechar o jogo de toques",
  intro: "toque no ritmo por {seconds} segundos a {bpm} BPM. perfeito vale 3 pontos, bom vale 1.",
  start: "começar",
  again: "jogar de novo",
  tap: "toque no dispositivo",
  tapIdle: "você pode testar o toque agora: nada conta até uma rodada começar.",
  tapReal: "ou toque na sua unidade real.",
  score: "pontos",
  time: "tempo",
  combo: "combo",
  seconds: "s",
  countdown: "prepare-se: {n}",
  beat: "batida {n}/{total}",
  waiting: "espere a batida",
  perfect: "perfeito",
  good: "bom",
  miss: "erro",
  early: "cedo",
  late: "tarde",
  resultHeading: "fim da rodada",
  rScore: "pontos: {n}",
  rCounts: "perfeito {p} · bom {g} · erro {m}",
  rMissedBeats: "batidas sem toque: {n}",
  rAccuracy: "precisão: {n}%",
  rCombo: "melhor combo: {n}",
  rBest: "melhor pontuação nesta visita: {n}",
  path: "cada toque passa pelos bytes da especificação: device_report button_event (confiança na especificação: vendor-doc).",
  srcNone: "nenhum toque ainda.",
  srcTwin: "último toque: simulado, vindo do gêmeo neste navegador.",
  srcReal: "último toque: da unidade real. a verificar no dispositivo real: os relatórios de toque ainda não foram verificados.",
  realNote: "uma unidade real conectada também conta, a verificar no dispositivo real: os relatórios de toque ainda não foram verificados.",
  notReady: "o gêmeo não está pronto: esse toque não foi enviado.",
  sendFail: "o gêmeo não aceitou o toque: {why}",
};

const es: Table = {
  heading: "juego de toques",
  close: "cerrar el juego de toques",
  intro: "toca al ritmo durante {seconds} segundos a {bpm} BPM. perfecto vale 3 puntos, bueno vale 1.",
  start: "empezar",
  again: "jugar otra vez",
  tap: "toca el dispositivo",
  tapIdle: "puedes probar el toque ahora: nada cuenta hasta que empiece una ronda.",
  tapReal: "o toca tu unidad real.",
  score: "puntos",
  time: "tiempo",
  combo: "combo",
  seconds: "s",
  countdown: "prepárate: {n}",
  beat: "pulso {n}/{total}",
  waiting: "espera el pulso",
  perfect: "perfecto",
  good: "bueno",
  miss: "fallo",
  early: "pronto",
  late: "tarde",
  resultHeading: "fin de la ronda",
  rScore: "puntos: {n}",
  rCounts: "perfecto {p} · bueno {g} · fallo {m}",
  rMissedBeats: "pulsos sin toque: {n}",
  rAccuracy: "precisión: {n}%",
  rCombo: "mejor combo: {n}",
  rBest: "mejor puntuación en esta visita: {n}",
  path: "cada toque pasa por los bytes de la especificación: device_report button_event (confianza en la especificación: vendor-doc).",
  srcNone: "todavía ningún toque.",
  srcTwin: "último toque: simulado, del gemelo en este navegador.",
  srcReal: "último toque: de la unidad real. por comprobar en el dispositivo real: los informes de toque aún no están verificados.",
  realNote: "una unidad real conectada también cuenta, por comprobar en el dispositivo real: los informes de toque aún no están verificados.",
  notReady: "el gemelo no está listo: ese toque no se envió.",
  sendFail: "el gemelo no aceptó el toque: {why}",
};

const fr: Table = {
  heading: "jeu de tapes",
  close: "fermer le jeu de tapes",
  intro: "tape en rythme pendant {seconds} secondes à {bpm} BPM. parfait vaut 3 points, bien vaut 1.",
  start: "commencer",
  again: "rejouer",
  tap: "tape sur l’appareil",
  tapIdle: "tu peux essayer la tape maintenant : rien ne compte avant le début d’une manche.",
  tapReal: "ou tape sur ton unité réelle.",
  score: "score",
  time: "temps",
  combo: "combo",
  seconds: "s",
  countdown: "prépare-toi : {n}",
  beat: "temps {n}/{total}",
  waiting: "attends le temps",
  perfect: "parfait",
  good: "bien",
  miss: "raté",
  early: "tôt",
  late: "tard",
  resultHeading: "fin de la manche",
  rScore: "score : {n}",
  rCounts: "parfait {p} · bien {g} · raté {m}",
  rMissedBeats: "temps sans tape : {n}",
  rAccuracy: "précision : {n}%",
  rCombo: "meilleur combo : {n}",
  rBest: "meilleur score de cette visite : {n}",
  path: "chaque tape passe par les octets de la spécification : device_report button_event (confiance dans la spécification : vendor-doc).",
  srcNone: "pas encore de tape.",
  srcTwin: "dernière tape : simulée, venue du jumeau dans ce navigateur.",
  srcReal: "dernière tape : de l’unité réelle. à vérifier sur l’appareil réel : les rapports de toucher ne sont pas encore vérifiés.",
  realNote: "une unité réelle connectée compte aussi, à vérifier sur l’appareil réel : les rapports de toucher ne sont pas encore vérifiés.",
  notReady: "le jumeau n’est pas prêt : cette tape n’a pas été envoyée.",
  sendFail: "le jumeau n’a pas pris la tape : {why}",
};

/** French wants a no-break space before ":" and ";" (the page's own tables do the same). */
function frenchSpacing(table: Table): Table {
  const out = { ...table };
  for (const k of Object.keys(out) as Key[]) out[k] = out[k].replace(/ ([:;?!])/g, " $1");
  return out;
}

export const GAME_TABLES: Record<Lang, Table> = { en, pt, es, fr: frenchSpacing(fr) };

/** A word of the panel, with `{name}` style parameters filled in. */
export function gt(lang: Lang, key: Key, params?: Record<string, string | number>): string {
  let text = GAME_TABLES[lang][key] ?? en[key];
  if (params) for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
  return text;
}
