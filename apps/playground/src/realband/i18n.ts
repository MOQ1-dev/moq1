// Every word of the real-band panel, in EN, PT-BR, ES and FR. English is the source: the other tables
// are typed against it, so a missing key is a type error. French punctuation spacing (a no-break
// space before ":" and ";") is applied by frenchSpacing below, as in the studio.

import type { Lang } from "../lang.ts";

const en = {
  heading: "real band",
  intro:
    "connect a band-qc-01 or ring-qc-01 near this computer over bluetooth and see it next to the twin. desktop chrome or edge.",
  readsHeading: "what this page reads",
  reads:
    "battery level and charging, live heart rate and whether the band is worn, today's steps, calories and distance, and the firmware and hardware version texts. it also sets the band's clock to this computer's time.",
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
  specUsed:
    "read with the spec of {device}, the device picked at the top: the spec has no rule yet to tell band and ring apart.",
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
  firmware: "firmware",
  hardware: "hardware",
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
  lost: "the band disconnected ({reason}). trying again...",
  lostFinal: "the band disconnected ({reason}). bring it closer and connect again.",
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
    "nível de bateria e carregamento, frequência cardíaca ao vivo e se a pulseira está no pulso, passos, calorias e distância de hoje, e os textos de versão de firmware e hardware. ela também acerta o relógio da pulseira com a hora deste computador.",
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
  specUsed:
    "lido com a especificação de {device}, o dispositivo escolhido no topo: a especificação ainda não tem uma regra para distinguir pulseira e anel.",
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
  firmware: "firmware",
  hardware: "hardware",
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
  lost: "a pulseira desconectou ({reason}). tentando de novo...",
  lostFinal: "a pulseira desconectou ({reason}). aproxime-a e conecte de novo.",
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
    "nivel de batería y carga, frecuencia cardiaca en vivo y si llevas la pulsera puesta, pasos, calorías y distancia de hoy, y los textos de versión de firmware y hardware. también pone la hora de la pulsera con la de este ordenador.",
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
  specUsed:
    "leído con la especificación de {device}, el dispositivo elegido arriba: la especificación aún no tiene una regla para distinguir pulsera y anillo.",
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
  firmware: "firmware",
  hardware: "hardware",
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
  lost: "la pulsera se desconectó ({reason}). intentando de nuevo...",
  lostFinal: "la pulsera se desconectó ({reason}). acércala y vuelve a conectar.",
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
    "le niveau de batterie et la charge, le rythme cardiaque en direct et si le bracelet est porté, les pas, calories et distance du jour, et les textes de version du firmware et du matériel. elle règle aussi l'horloge du bracelet sur l'heure de cet ordinateur.",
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
  specUsed:
    "lu avec la spécification de {device}, l'appareil choisi en haut : la spécification n'a pas encore de règle pour distinguer bracelet et bague.",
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
  firmware: "firmware",
  hardware: "matériel",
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
  lost: "le bracelet s'est déconnecté ({reason}). nouvel essai...",
  lostFinal: "le bracelet s'est déconnecté ({reason}). rapproche-le et reconnecte-le.",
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

function frenchSpacing(table: Table): Table {
  const out = { ...table };
  for (const k of Object.keys(out) as Key[]) out[k] = out[k].replace(/ ([:;?!])/g, " $1");
  return out;
}

const TABLES: Record<Lang, Table> = { en, pt, es, fr: frenchSpacing(fr) };

export function rt(lang: Lang, key: Key, params?: Record<string, string | number>): string {
  let text = TABLES[lang][key] ?? en[key];
  if (params) for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
  return text;
}

export const REAL_TABLES = TABLES;
