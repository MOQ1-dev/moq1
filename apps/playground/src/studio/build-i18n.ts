// The words of the "start building" panel, in EN, PT-BR, ES and FR. They live with the panel (its own
// chunk, loaded when the panel first opens), not with the studio's words. English is the source: the
// other tables are typed against it, so a missing key is a type error. The same rules as studio/i18n.ts:
// all lowercase except MOQ1 and the acronyms JSON and KB; French spacing is applied by frenchSpacing.

import type { Lang } from "../lang.ts";
import { frenchSpacing } from "./i18n.ts";

const en = {
  buildAria: "start building",
  buildIntro:
    "your layout is one small file, moq1.app.json. download it, share the link, save it in this browser or hand it to your agent.",
  downloadConfig: "download moq1.app.json",
  downloadDone: "moq1.app.json downloaded. put it in a clone of the repo and run the command below.",
  openConfig: "open a config file",
  configOpened: "layout opened: {name}.",
  configInvalid: "this is not a valid moq1.app.json: {why}. nothing was changed.",
  configNotJson: "this file is not valid JSON. nothing was changed.",
  configTooBig: "this file is bigger than 64 KB, so it is not a moq1.app.json. nothing was changed.",
  configOtherDevice:
    "this layout is for {id}, but this page runs {now}. it is open here; switch the device to see it as built.",
  switchDevice: "switch to {id}",
  shareLink: "copy share link",
  shareNote: "the link holds the whole layout and the device. MOQ1 stores nothing: no account, no server copy.",
  saveHeading: "save in this browser",
  saveNameLabel: "name",
  saveButton: "save",
  savedOk: "saved: {name}.",
  savedDropped: "saved: {name}. only the newest 20 are kept, so the oldest was removed.",
  savedNote: "saved layouts stay in this browser only: never uploaded, never synced.",
  savedEmpty: "nothing saved yet.",
  savedListAria: "saved layouts",
  savedOpen: "open",
  savedDelete: "delete",
  savedOpenAria: "open {name}",
  savedDeleteAria: "delete {name}",
  savedDeleted: "deleted: {name}.",
  storageRefused: "this browser does not let the page save (private window?). everything else still works.",
  promptCopy: "copy agent prompt",
  promptDone: "agent prompt copied. paste it into your agent.",
  promptFail: "could not copy; select the text in the box and copy it by hand.",
  promptLabel: "agent prompt",
  cliHeading: "or run it yourself",
  cliCopy: "copy command",
  cliDone: "command copied.",
  cliFail: "could not copy; select the command and copy it by hand.",
  cliNote: "run this in the root of a clone of the repo, after downloading the config.",
  cliPlanned: "phone apps are planned; this builds the web app.",
};

export type BuildKey = keyof typeof en;
type Table = Record<BuildKey, string>;

const pt: Table = {
  buildAria: "começar a construir",
  buildIntro:
    "seu layout é um arquivinho só, moq1.app.json. baixe, compartilhe o link, salve neste navegador ou entregue ao seu agente.",
  downloadConfig: "baixar moq1.app.json",
  downloadDone: "moq1.app.json baixado. coloque numa cópia do repositório e rode o comando abaixo.",
  openConfig: "abrir um arquivo de config",
  configOpened: "layout aberto: {name}.",
  configInvalid: "este não é um moq1.app.json válido: {why}. nada foi alterado.",
  configNotJson: "este arquivo não é um JSON válido. nada foi alterado.",
  configTooBig: "este arquivo passa de 64 KB, então não é um moq1.app.json. nada foi alterado.",
  configOtherDevice:
    "este layout é para {id}, mas esta página roda {now}. ele está aberto aqui; troque o dispositivo para ver como foi feito.",
  switchDevice: "trocar para {id}",
  shareLink: "copiar link para compartilhar",
  shareNote: "o link guarda o layout inteiro e o dispositivo. o MOQ1 não guarda nada: sem conta, sem cópia em servidor.",
  saveHeading: "salvar neste navegador",
  saveNameLabel: "nome",
  saveButton: "salvar",
  savedOk: "salvo: {name}.",
  savedDropped: "salvo: {name}. só os 20 mais novos ficam, então o mais antigo foi removido.",
  savedNote: "layouts salvos ficam só neste navegador: nunca são enviados nem sincronizados.",
  savedEmpty: "nada salvo ainda.",
  savedListAria: "layouts salvos",
  savedOpen: "abrir",
  savedDelete: "apagar",
  savedOpenAria: "abrir {name}",
  savedDeleteAria: "apagar {name}",
  savedDeleted: "apagado: {name}.",
  storageRefused: "este navegador não deixa a página salvar (janela privada?). o resto continua funcionando.",
  promptCopy: "copiar prompt para o agente",
  promptDone: "prompt copiado. cole no seu agente.",
  promptFail: "não deu para copiar; selecione o texto da caixa e copie à mão.",
  promptLabel: "prompt para o agente",
  cliHeading: "ou rode você mesmo",
  cliCopy: "copiar comando",
  cliDone: "comando copiado.",
  cliFail: "não deu para copiar; selecione o comando e copie à mão.",
  cliNote: "rode na raiz de uma cópia do repositório, depois de baixar a config.",
  cliPlanned: "apps de celular estão planejados; isto gera o app web.",
};

const es: Table = {
  buildAria: "empezar a construir",
  buildIntro:
    "tu diseño es un archivo pequeño, moq1.app.json. descárgalo, comparte el enlace, guárdalo en este navegador o entrégalo a tu agente.",
  downloadConfig: "descargar moq1.app.json",
  downloadDone: "moq1.app.json descargado. ponlo en un clon del repositorio y ejecuta el comando de abajo.",
  openConfig: "abrir un archivo de config",
  configOpened: "diseño abierto: {name}.",
  configInvalid: "este no es un moq1.app.json válido: {why}. no se cambió nada.",
  configNotJson: "este archivo no es un JSON válido. no se cambió nada.",
  configTooBig: "este archivo pesa más de 64 KB, así que no es un moq1.app.json. no se cambió nada.",
  configOtherDevice:
    "este diseño es para {id}, pero esta página usa {now}. está abierto aquí; cambia de dispositivo para verlo como se construye.",
  switchDevice: "cambiar a {id}",
  shareLink: "copiar enlace para compartir",
  shareNote: "el enlace guarda el diseño entero y el dispositivo. MOQ1 no guarda nada: sin cuenta, sin copia en un servidor.",
  saveHeading: "guardar en este navegador",
  saveNameLabel: "nombre",
  saveButton: "guardar",
  savedOk: "guardado: {name}.",
  savedDropped: "guardado: {name}. solo se conservan los 20 más recientes, así que se quitó el más antiguo.",
  savedNote: "los diseños guardados se quedan solo en este navegador: nunca se suben ni se sincronizan.",
  savedEmpty: "aún no hay nada guardado.",
  savedListAria: "diseños guardados",
  savedOpen: "abrir",
  savedDelete: "borrar",
  savedOpenAria: "abrir {name}",
  savedDeleteAria: "borrar {name}",
  savedDeleted: "borrado: {name}.",
  storageRefused: "este navegador no deja que la página guarde (¿ventana privada?). lo demás sigue funcionando.",
  promptCopy: "copiar prompt para el agente",
  promptDone: "prompt copiado. pégalo en tu agente.",
  promptFail: "no se pudo copiar; selecciona el texto del cuadro y cópialo a mano.",
  promptLabel: "prompt para el agente",
  cliHeading: "o ejecútalo tú",
  cliCopy: "copiar comando",
  cliDone: "comando copiado.",
  cliFail: "no se pudo copiar; selecciona el comando y cópialo a mano.",
  cliNote: "ejecútalo en la raíz de un clon del repositorio, después de descargar la config.",
  cliPlanned: "las apps de móvil están planificadas; esto construye la app web.",
};

const fr: Table = {
  buildAria: "commencer à construire",
  buildIntro:
    "ta mise en page tient dans un petit fichier, moq1.app.json. télécharge-le, partage le lien, enregistre-le dans ce navigateur ou confie-le à ton agent.",
  downloadConfig: "télécharger moq1.app.json",
  downloadDone: "moq1.app.json téléchargé. mets-le dans un clone du dépôt et lance la commande ci-dessous.",
  openConfig: "ouvrir un fichier de config",
  configOpened: "mise en page ouverte : {name}.",
  configInvalid: "ce n'est pas un moq1.app.json valide : {why}. rien n'a été modifié.",
  configNotJson: "ce fichier n'est pas du JSON valide. rien n'a été modifié.",
  configTooBig: "ce fichier dépasse 64 KB, ce n'est donc pas un moq1.app.json. rien n'a été modifié.",
  configOtherDevice:
    "cette mise en page est pour {id}, mais cette page fait tourner {now}. elle est ouverte ici ; change d'appareil pour la voir telle que construite.",
  switchDevice: "passer à {id}",
  shareLink: "copier le lien de partage",
  shareNote: "le lien contient toute la mise en page et l'appareil. MOQ1 ne garde rien : pas de compte, pas de copie sur un serveur.",
  saveHeading: "enregistrer dans ce navigateur",
  saveNameLabel: "nom",
  saveButton: "enregistrer",
  savedOk: "enregistré : {name}.",
  savedDropped: "enregistré : {name}. seules les 20 plus récentes sont gardées, la plus ancienne a donc été retirée.",
  savedNote: "les mises en page enregistrées restent dans ce navigateur : jamais envoyées, jamais synchronisées.",
  savedEmpty: "rien d'enregistré pour l'instant.",
  savedListAria: "mises en page enregistrées",
  savedOpen: "ouvrir",
  savedDelete: "supprimer",
  savedOpenAria: "ouvrir {name}",
  savedDeleteAria: "supprimer {name}",
  savedDeleted: "supprimé : {name}.",
  storageRefused: "ce navigateur ne laisse pas la page enregistrer (fenêtre privée ?). le reste fonctionne toujours.",
  promptCopy: "copier le prompt pour l'agent",
  promptDone: "prompt copié. colle-le dans ton agent.",
  promptFail: "la copie n'a pas marché ; sélectionne le texte de la boîte et copie-le à la main.",
  promptLabel: "prompt pour l'agent",
  cliHeading: "ou lance-le toi-même",
  cliCopy: "copier la commande",
  cliDone: "commande copiée.",
  cliFail: "la copie n'a pas marché ; sélectionne la commande et copie-la à la main.",
  cliNote: "lance-la à la racine d'un clone du dépôt, après avoir téléchargé la config.",
  cliPlanned: "les apps pour téléphone sont prévues ; cela construit l'app web.",
};

const TABLES: Record<Lang, Table> = { en, pt, es, fr: frenchSpacing(fr) };

export function bt(lang: Lang, key: BuildKey, params?: Record<string, string | number>): string {
  let text = TABLES[lang][key] ?? en[key];
  if (params) for (const [k, v] of Object.entries(params)) text = text.split(`{${k}}`).join(String(v));
  return text;
}

export const BUILD_TABLES = TABLES;
