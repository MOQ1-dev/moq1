// Every word of the real-band panel, in EN, PT-BR, ES and FR. English is the source: the other tables
// are typed against it, so a missing key is a type error. French punctuation spacing (a no-break
// space before ":" and ";") is applied by frenchSpacing below, as in the studio.

import type { Lang } from "../lang.ts";

// The labels that name the device ("real band", "connect a real band") have a ring wording: the tables
// named ring* below override them, and the panel asks for the wording of the device picked at the top
// (see `rt`). Everything else is the same for both.
const en = {
  heading: "real band",
  intro:
    "connect a band-qc-01 or ring-qc-01 near this computer over bluetooth and see it next to the twin. desktop chrome or edge.",
  readsHeading: "what this page reads",
  reads:
    "battery level and charging, live heart rate and whether the band is worn, today's steps, calories and distance, and the firmware and hardware versions. it also sets the band's clock to this computer's time.",
  staysHeading: "where it goes",
  stays:
    "nowhere. the values stay in this browser tab and are gone when you disconnect or close it: no server, no account, nothing stored, nothing sent.",
  chooser:
    "your browser then shows its own list of nearby devices: pick your band there. you can disconnect at any time, and remove the permission in the browser's site settings.",
  wellness: "wellness readings only, not a medical device.",
  confidence:
    "only a few commands are verified on a real band and ring so far (live heart rate and most fields are not): a value may be read wrong. the twin stays the reference.",
  allDevices: "list every nearby device (if your band does not show up)",
  connect: "connect a real band",
  connecting: "waiting for the browser's device list...",
  starting: "connected to {name}: reading...",
  connected: "connected to {name}",
  noName: "a device with no name",
  specUsed: "read with the spec of {device}.",
  switched: "this is {kind}: switched to {device}",
  kindBand: "a band",
  kindRing: "a ring",
  reconnect: "reconnect to {name}",
  reconnectNote: "this site was allowed to use it before: this skips the browser's list.",
  mouse:
    "no band found. if a mac used this band before, it may hold it as a mouse: turn bluetooth off and on on that mac, or pick the band in the system bluetooth list, then try again.",
  disconnect: "disconnect",
  disconnected: "disconnected. nothing was kept.",
  valuesAria: "values read from the real band",
  hr: "heart rate",
  worn: "worn",
  steps: "steps today",
  calories: "calories today",
  distance: "distance today",
  battery: "battery",
  charging: "charging",
  fwRead: "firmware read from the device",
  fwVersion: "firmware read from the device · version {version}",
  hwRead: "hardware read from the device",
  hwVersion: "hardware read from the device · version {version}",
  link: "link",
  up: "up",
  down: "down",
  yes: "yes",
  no: "no",
  notRead: "not read yet",
  measuring: "measuring, about 30 s",
  notWorn: "not worn",
  follow: "the studio preview follows the real band",
  followNote: "heart rate, steps, battery and link in the studio come from the band; sleep and history from the twin.",
  lost: "the band disconnected{reason}. trying again...",
  lostFinal: "the band disconnected{reason}. bring it closer and connect again.",
  noAdapter: "this computer reports no bluetooth adapter, or bluetooth is off.",
  fail_unsupported: "this browser has no web bluetooth: use chrome or edge on a desktop.",
  fail_cancelled: "no device picked. nothing was read.",
  fail_denied: "the browser did not allow bluetooth for this page: check the site settings.",
  fail_services:
    "the device did not offer the services of the spec: it may be another device or another firmware. nothing was read.",
  fail_lost: "the connection failed: bring the band closer and try again.",
  fail_unknown: "the connection failed: {reason}",
  close: "close the real band panel",
};

export type Key = keyof typeof en;
type Table = Record<Key, string>;

const pt: Table = {
  heading: "pulseira real",
  intro:
    "conecte uma band-qc-01 ou ring-qc-01 perto deste computador por bluetooth e veja ao lado do gêmeo. chrome ou edge no computador.",
  readsHeading: "o que esta página lê",
  reads:
    "nível de bateria e carregamento, frequência cardíaca ao vivo e se a pulseira está no pulso, passos, calorias e distância de hoje, e as versões de firmware e hardware. ela também acerta o relógio da pulseira com a hora deste computador.",
  staysHeading: "para onde vai",
  stays:
    "para lugar nenhum. os valores ficam nesta aba do navegador e somem quando você desconecta ou fecha a aba: sem servidor, sem conta, nada guardado, nada enviado.",
  chooser:
    "depois o navegador mostra a própria lista de dispositivos próximos: escolha sua pulseira lá. você pode desconectar quando quiser e remover a permissão nas configurações do site no navegador.",
  wellness: "só leituras de bem-estar, não é um dispositivo médico.",
  confidence:
    "só alguns comandos foram verificados numa pulseira e num anel reais até agora (frequência cardíaca ao vivo e a maioria dos campos não): um valor pode ser lido errado. o gêmeo continua sendo a referência.",
  allDevices: "listar todos os dispositivos próximos (se a sua pulseira não aparecer)",
  connect: "conectar uma pulseira real",
  connecting: "esperando a lista de dispositivos do navegador...",
  starting: "conectado a {name}: lendo...",
  connected: "conectado a {name}",
  noName: "um dispositivo sem nome",
  specUsed: "lido com a especificação de {device}.",
  switched: "isto é {kind}: troquei para {device}",
  kindBand: "uma pulseira",
  kindRing: "um anel",
  reconnect: "reconectar a {name}",
  reconnectNote: "este site já teve permissão para usá-lo: isto pula a lista do navegador.",
  mouse:
    "nenhuma pulseira encontrada. se um mac usou esta pulseira antes, ele pode estar segurando-a como um mouse: desligue e ligue o bluetooth nesse mac, ou escolha a pulseira na lista de bluetooth do sistema, e tente de novo.",
  disconnect: "desconectar",
  disconnected: "desconectado. nada foi guardado.",
  valuesAria: "valores lidos da pulseira real",
  hr: "frequência cardíaca",
  worn: "no pulso",
  steps: "passos hoje",
  calories: "calorias hoje",
  distance: "distância hoje",
  battery: "bateria",
  charging: "carregando",
  fwRead: "firmware lido do dispositivo",
  fwVersion: "firmware lido do dispositivo · versão {version}",
  hwRead: "hardware lido do dispositivo",
  hwVersion: "hardware lido do dispositivo · versão {version}",
  link: "conexão",
  up: "ativa",
  down: "caiu",
  yes: "sim",
  no: "não",
  notRead: "ainda não lido",
  measuring: "medindo, cerca de 30 s",
  notWorn: "fora do pulso",
  follow: "a prévia do estúdio segue a pulseira real",
  followNote: "frequência cardíaca, passos, bateria e conexão no estúdio vêm da pulseira; sono e histórico, do gêmeo.",
  lost: "a pulseira desconectou{reason}. tentando de novo...",
  lostFinal: "a pulseira desconectou{reason}. aproxime-a e conecte de novo.",
  noAdapter: "este computador diz que não tem adaptador bluetooth, ou o bluetooth está desligado.",
  fail_unsupported: "este navegador não tem web bluetooth: use chrome ou edge no computador.",
  fail_cancelled: "nenhum dispositivo escolhido. nada foi lido.",
  fail_denied: "o navegador não permitiu bluetooth para esta página: veja as configurações do site.",
  fail_services:
    "o dispositivo não ofereceu os serviços da especificação: pode ser outro dispositivo ou outro firmware. nada foi lido.",
  fail_lost: "a conexão falhou: aproxime a pulseira e tente de novo.",
  fail_unknown: "a conexão falhou: {reason}",
  close: "fechar o painel da pulseira real",
};

const es: Table = {
  heading: "pulsera real",
  intro:
    "conecta una band-qc-01 o ring-qc-01 cerca de este ordenador por bluetooth y mírala junto al gemelo. chrome o edge de escritorio.",
  readsHeading: "qué lee esta página",
  reads:
    "nivel de batería y carga, frecuencia cardiaca en vivo y si llevas la pulsera puesta, pasos, calorías y distancia de hoy, y las versiones de firmware y hardware. también pone la hora de la pulsera con la de este ordenador.",
  staysHeading: "adónde va",
  stays:
    "a ningún sitio. los valores se quedan en esta pestaña del navegador y desaparecen al desconectar o cerrarla: sin servidor, sin cuenta, nada guardado, nada enviado.",
  chooser:
    "luego el navegador muestra su propia lista de dispositivos cercanos: elige ahí tu pulsera. puedes desconectar cuando quieras y quitar el permiso en la configuración del sitio del navegador.",
  wellness: "solo lecturas de bienestar, no es un dispositivo médico.",
  confidence:
    "solo unos pocos comandos están verificados en una pulsera y un anillo reales por ahora (el ritmo cardíaco en vivo y la mayoría de los campos no): un valor puede leerse mal. el gemelo sigue siendo la referencia.",
  allDevices: "mostrar todos los dispositivos cercanos (si tu pulsera no aparece)",
  connect: "conectar una pulsera real",
  connecting: "esperando la lista de dispositivos del navegador...",
  starting: "conectado a {name}: leyendo...",
  connected: "conectado a {name}",
  noName: "un dispositivo sin nombre",
  specUsed: "leído con la especificación de {device}.",
  switched: "esto es {kind}: cambié a {device}",
  kindBand: "una pulsera",
  kindRing: "un anillo",
  reconnect: "reconectar con {name}",
  reconnectNote: "este sitio ya tuvo permiso para usarlo: esto se salta la lista del navegador.",
  mouse:
    "no se encontró ninguna pulsera. si un mac usó esta pulsera antes, puede tenerla como un ratón: apaga y enciende el bluetooth en ese mac, o elige la pulsera en la lista de bluetooth del sistema, y vuelve a intentarlo.",
  disconnect: "desconectar",
  disconnected: "desconectado. no se guardó nada.",
  valuesAria: "valores leídos de la pulsera real",
  hr: "frecuencia cardiaca",
  worn: "puesta",
  steps: "pasos hoy",
  calories: "calorías hoy",
  distance: "distancia hoy",
  battery: "batería",
  charging: "cargando",
  fwRead: "firmware leído del dispositivo",
  fwVersion: "firmware leído del dispositivo · versión {version}",
  hwRead: "hardware leído del dispositivo",
  hwVersion: "hardware leído del dispositivo · versión {version}",
  link: "conexión",
  up: "activa",
  down: "caída",
  yes: "sí",
  no: "no",
  notRead: "aún sin leer",
  measuring: "midiendo, unos 30 s",
  notWorn: "no puesta",
  follow: "la vista previa del estudio sigue a la pulsera real",
  followNote: "frecuencia cardiaca, pasos, batería y conexión en el estudio vienen de la pulsera; sueño e historial, del gemelo.",
  lost: "la pulsera se desconectó{reason}. intentando de nuevo...",
  lostFinal: "la pulsera se desconectó{reason}. acércala y vuelve a conectar.",
  noAdapter: "este ordenador dice que no tiene adaptador bluetooth, o el bluetooth está apagado.",
  fail_unsupported: "este navegador no tiene web bluetooth: usa chrome o edge de escritorio.",
  fail_cancelled: "no se eligió ningún dispositivo. no se leyó nada.",
  fail_denied: "el navegador no permitió bluetooth en esta página: revisa la configuración del sitio.",
  fail_services:
    "el dispositivo no ofreció los servicios de la especificación: puede ser otro dispositivo u otro firmware. no se leyó nada.",
  fail_lost: "la conexión falló: acerca la pulsera e inténtalo de nuevo.",
  fail_unknown: "la conexión falló: {reason}",
  close: "cerrar el panel de la pulsera real",
};

const fr: Table = {
  heading: "bracelet réel",
  intro:
    "connecte un band-qc-01 ou ring-qc-01 près de cet ordinateur en bluetooth et vois-le à côté du jumeau. chrome ou edge sur ordinateur.",
  readsHeading: "ce que cette page lit",
  reads:
    "le niveau de batterie et la charge, le rythme cardiaque en direct et si le bracelet est porté, les pas, calories et distance du jour, et les versions du firmware et du matériel. elle règle aussi l'horloge du bracelet sur l'heure de cet ordinateur.",
  staysHeading: "où ça va",
  stays:
    "nulle part. les valeurs restent dans cet onglet du navigateur et disparaissent quand tu te déconnectes ou le fermes : pas de serveur, pas de compte, rien de gardé, rien d'envoyé.",
  chooser:
    "ensuite ton navigateur affiche sa propre liste d'appareils proches : choisis ton bracelet. tu peux te déconnecter à tout moment et retirer l'autorisation dans les paramètres du site du navigateur.",
  wellness: "mesures de bien-être uniquement, pas un dispositif médical.",
  confidence:
    "seules quelques commandes sont vérifiées sur un vrai bracelet et une vraie bague pour l'instant (pas la fréquence cardiaque en direct ni la plupart des champs) : une valeur peut être mal lue. le jumeau reste la référence.",
  allDevices: "lister tous les appareils proches (si ton bracelet n'apparaît pas)",
  connect: "connecter un bracelet réel",
  connecting: "en attente de la liste d'appareils du navigateur...",
  starting: "connecté à {name} : lecture...",
  connected: "connecté à {name}",
  noName: "un appareil sans nom",
  specUsed: "lu avec la spécification de {device}.",
  switched: "c'est {kind} : passage à {device}",
  kindBand: "un bracelet",
  kindRing: "une bague",
  reconnect: "se reconnecter à {name}",
  reconnectNote: "ce site avait déjà l'autorisation de l'utiliser : cela saute la liste du navigateur.",
  mouse:
    "aucun bracelet trouvé. si un mac a utilisé ce bracelet avant, il le garde peut-être comme une souris : éteins et rallume le bluetooth sur ce mac, ou choisis le bracelet dans la liste bluetooth du système, puis réessaie.",
  disconnect: "se déconnecter",
  disconnected: "déconnecté. rien n'a été gardé.",
  valuesAria: "valeurs lues sur le bracelet réel",
  hr: "rythme cardiaque",
  worn: "porté",
  steps: "pas aujourd'hui",
  calories: "calories aujourd'hui",
  distance: "distance aujourd'hui",
  battery: "batterie",
  charging: "en charge",
  fwRead: "firmware lu depuis l'appareil",
  fwVersion: "firmware lu depuis l'appareil · version {version}",
  hwRead: "matériel lu depuis l'appareil",
  hwVersion: "matériel lu depuis l'appareil · version {version}",
  link: "liaison",
  up: "active",
  down: "coupée",
  yes: "oui",
  no: "non",
  notRead: "pas encore lu",
  measuring: "mesure en cours, environ 30 s",
  notWorn: "non porté",
  follow: "l'aperçu du studio suit le bracelet réel",
  followNote: "rythme cardiaque, pas, batterie et liaison dans le studio viennent du bracelet ; sommeil et historique, du jumeau.",
  lost: "le bracelet s'est déconnecté{reason}. nouvel essai...",
  lostFinal: "le bracelet s'est déconnecté{reason}. rapproche-le et reconnecte-le.",
  noAdapter: "cet ordinateur n'a pas d'adaptateur bluetooth, ou le bluetooth est éteint.",
  fail_unsupported: "ce navigateur n'a pas web bluetooth : utilise chrome ou edge sur ordinateur.",
  fail_cancelled: "aucun appareil choisi. rien n'a été lu.",
  fail_denied: "le navigateur n'a pas autorisé le bluetooth pour cette page : vérifie les paramètres du site.",
  fail_services:
    "l'appareil n'a pas proposé les services de la spécification : c'est peut-être un autre appareil ou un autre firmware. rien n'a été lu.",
  fail_lost: "la connexion a échoué : rapproche le bracelet et réessaie.",
  fail_unknown: "la connexion a échoué : {reason}",
  close: "fermer le panneau du bracelet réel",
};

/** The wording for a ring, for the labels that name the device. The same keys in every language. */
const ringEn = {
  heading: "real ring",
  reads:
    "battery level and charging, live heart rate and whether the ring is worn, today's steps, calories and distance, and the firmware and hardware versions. it also sets the ring's clock to this computer's time.",
  chooser:
    "your browser then shows its own list of nearby devices: pick your ring there. you can disconnect at any time, and remove the permission in the browser's site settings.",
  allDevices: "list every nearby device (if your ring does not show up)",
  connect: "connect a real ring",
  mouse:
    "no ring found. if a mac used this ring before, it may still hold it: turn bluetooth off and on on that mac, or pick the ring in the system bluetooth list, then try again.",
  valuesAria: "values read from the real ring",
  worn: "worn",
  notWorn: "not worn",
  follow: "the studio preview follows the real ring",
  followNote: "heart rate, steps, battery and link in the studio come from the ring; sleep and history from the twin.",
  lost: "the ring disconnected{reason}. trying again...",
  lostFinal: "the ring disconnected{reason}. bring it closer and connect again.",
  fail_lost: "the connection failed: bring the ring closer and try again.",
  close: "close the real ring panel",
};
type RingTable = Record<keyof typeof ringEn, string>;

const ringPt: RingTable = {
  heading: "anel real",
  reads:
    "nível de bateria e carregamento, frequência cardíaca ao vivo e se o anel está no dedo, passos, calorias e distância de hoje, e as versões de firmware e hardware. ela também acerta o relógio do anel com a hora deste computador.",
  chooser:
    "depois o navegador mostra a própria lista de dispositivos próximos: escolha seu anel lá. você pode desconectar quando quiser e remover a permissão nas configurações do site no navegador.",
  allDevices: "listar todos os dispositivos próximos (se o seu anel não aparecer)",
  connect: "conectar um anel real",
  mouse:
    "nenhum anel encontrado. se um mac usou este anel antes, ele pode ainda estar com ele: desligue e ligue o bluetooth nesse mac, ou escolha o anel na lista de bluetooth do sistema, e tente de novo.",
  valuesAria: "valores lidos do anel real",
  worn: "no dedo",
  notWorn: "fora do dedo",
  follow: "a prévia do estúdio segue o anel real",
  followNote: "frequência cardíaca, passos, bateria e conexão no estúdio vêm do anel; sono e histórico, do gêmeo.",
  lost: "o anel desconectou{reason}. tentando de novo...",
  lostFinal: "o anel desconectou{reason}. aproxime-o e conecte de novo.",
  fail_lost: "a conexão falhou: aproxime o anel e tente de novo.",
  close: "fechar o painel do anel real",
};

const ringEs: RingTable = {
  heading: "anillo real",
  reads:
    "nivel de batería y carga, frecuencia cardiaca en vivo y si llevas el anillo puesto, pasos, calorías y distancia de hoy, y las versiones de firmware y hardware. también pone la hora del anillo con la de este ordenador.",
  chooser:
    "luego el navegador muestra su propia lista de dispositivos cercanos: elige ahí tu anillo. puedes desconectar cuando quieras y quitar el permiso en la configuración del sitio del navegador.",
  allDevices: "mostrar todos los dispositivos cercanos (si tu anillo no aparece)",
  connect: "conectar un anillo real",
  mouse:
    "no se encontró ningún anillo. si un mac usó este anillo antes, puede seguir teniéndolo: apaga y enciende el bluetooth en ese mac, o elige el anillo en la lista de bluetooth del sistema, y vuelve a intentarlo.",
  valuesAria: "valores leídos del anillo real",
  worn: "puesto",
  notWorn: "no puesto",
  follow: "la vista previa del estudio sigue al anillo real",
  followNote: "frecuencia cardiaca, pasos, batería y conexión en el estudio vienen del anillo; sueño e historial, del gemelo.",
  lost: "el anillo se desconectó{reason}. intentando de nuevo...",
  lostFinal: "el anillo se desconectó{reason}. acércalo y vuelve a conectar.",
  fail_lost: "la conexión falló: acerca el anillo e inténtalo de nuevo.",
  close: "cerrar el panel del anillo real",
};

const ringFr: RingTable = {
  heading: "bague réelle",
  reads:
    "le niveau de batterie et la charge, le rythme cardiaque en direct et si la bague est portée, les pas, calories et distance du jour, et les versions du firmware et du matériel. elle règle aussi l'horloge de la bague sur l'heure de cet ordinateur.",
  chooser:
    "ensuite ton navigateur affiche sa propre liste d'appareils proches : choisis ta bague. tu peux te déconnecter à tout moment et retirer l'autorisation dans les paramètres du site du navigateur.",
  allDevices: "lister tous les appareils proches (si ta bague n'apparaît pas)",
  connect: "connecter une bague réelle",
  mouse:
    "aucune bague trouvée. si un mac a utilisé cette bague avant, il la garde peut-être encore : éteins et rallume le bluetooth sur ce mac, ou choisis la bague dans la liste bluetooth du système, puis réessaie.",
  valuesAria: "valeurs lues sur la bague réelle",
  worn: "portée",
  notWorn: "non portée",
  follow: "l'aperçu du studio suit la bague réelle",
  followNote: "rythme cardiaque, pas, batterie et liaison dans le studio viennent de la bague ; sommeil et historique, du jumeau.",
  lost: "la bague s'est déconnectée{reason}. nouvel essai...",
  lostFinal: "la bague s'est déconnectée{reason}. rapproche-la et reconnecte-la.",
  fail_lost: "la connexion a échoué : rapproche la bague et réessaie.",
  close: "fermer le panneau de la bague réelle",
};

function frenchSpacing<T extends Record<string, string>>(table: T): T {
  const out = { ...table };
  for (const k of Object.keys(out) as (keyof T)[]) out[k] = out[k].replace(/ ([:;?!])/g, " $1") as T[keyof T];
  return out;
}

const TABLES: Record<Lang, Table> = { en, pt, es, fr: frenchSpacing(fr) };
const RING_TABLES: Record<Lang, RingTable> = { en: ringEn, pt: ringPt, es: ringEs, fr: frenchSpacing(ringFr) };

/** A word of the panel. `kind` is the picked device's kind: a ring gets its own wording where the
 *  label names the device ("real ring", "connect a real ring"). */
export function rt(lang: Lang, key: Key, params?: Record<string, string | number>, kind: string = "band"): string {
  const ring: Partial<Record<Key, string>> | null = kind === "ring" ? RING_TABLES[lang] : null;
  let text = ring?.[key] ?? TABLES[lang][key] ?? en[key];
  if (params) for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
  return text;
}

export const REAL_TABLES = TABLES;
export const REAL_RING_TABLES = RING_TABLES;
