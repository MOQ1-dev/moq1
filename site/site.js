(function () {
  "use strict";
  var root = document.documentElement;
  root.classList.add("js");

  var T = {
  en: {
    crew: "MOQ1.dev, from a small crew of curious people in SZ",
    e1: "error: MOQ is 1,000 units. a wechat call and an NDA come first. datasheet: PDF, chinese only.",
    e2: "error: the SDK is a closed binary. simulator not supported.",
    ok: "ok: the full protocol, a twin your agent can build against tonight, and one real unit when it works.",
    askLabel: "give this to your agent:",
    ask: "read https://github.com/MOQ1-dev/manual to learn who MOQ1.dev is, then clone https://github.com/MOQ1-dev/moq1 and follow its AGENTS.md. in my language: tell me who MOQ1.dev is, show me every device in the catalog and what each can do, ask me what i want to make, pick the device that fits, run its twin on my machine and build it with me. fork it when it is worth keeping.",
    enter: "build yourself",
    enterHint: "press enter or click",
    language: "language:",
    copy: "[COPY]",
    copied: "[COPIED]",
    copyAria: "copy the prompt",
    copyfail: "press Ctrl+C or Cmd+C to copy the selected text.",
    rsvTitle: "reservations open soon.",
    rsvBody: "there is no form here and nothing is collected. when reservations open, this page will say so.",
    rsvAge: "buyers must be 18 or older, or buy through a parent or guardian. no payments are taken.",
    back: "back to MOQ1.dev",
    legal: "wellness, not medical · provided as-is ·",
    legalLink: "disclaimer and privacy",
    standLine: "bring your agent. it reads our docs and builds your app. your app talks to a real band or ring, here.",
    standWebHead: "web · about 5 minutes",
    standWeb: "chrome on a laptop or an android phone (web bluetooth). your agent builds a web app and runs it.",
    standAndroidHead: "android · takes longer",
    standAndroid: "if you brought a laptop with android studio, your agent builds a native kotlin app for an android phone over BLE. you need android studio, a USB cable and developer mode on the phone.",
    standAndroidGuide: "the android guide: every step, and which ones only you can do.",
    standDevicesHead: "the devices",
    standDevices: "ask the crew which one is free. one app per device at a time.",
    standTwin: "no device free, or bluetooth fails? your app runs on the twin, the same protocol in software, on both tracks. switch to a real device when one is free.",
    standDesign: "design your app first. open the app config in the playground, pick a template, save moq1.app.json.",
    standAsk: "clone https://github.com/MOQ1-dev/moq1 and follow its AGENTS.md, then read docs/agents/studio.md. talk to me in my language. if i have a moq1.app.json (designed in the playground's app config), build from it. if not, ask me what i want, write a moq1.app.json with the template starter and my choices, and check it with `moq1 app validate moq1.app.json`. build the web app with `moq1 app new --from moq1.app.json --platform web` and run it. if i brought a laptop with android studio and want a native android app, build it with `moq1 app new --from moq1.app.json --platform android` and follow docs/agents/android.md instead. then ask me which device i hold, band 1, band 2, ring 1 or ring 2 (the name on its sticker; its friendly name is moq1 plus that, for example `moq1 device connect --device ring-qc-01 --name 'moq1 ring 1'`, and `--name 'ring 1'` works too; never show the advertised name), and connect to it with the app's connect real device control. if that device is busy or bluetooth fails, keep the app on the twin and tell me. estimate, not medical: no diagnosis, no medical claims."
  },
  pt: {
    crew: "MOQ1.dev, de uma pequena equipe de pessoas curiosas em SZ",
    e1: "erro: o MOQ é de 1.000 unidades. antes vêm uma ligação no wechat e um NDA. datasheet: PDF, só em chinês.",
    e2: "erro: o SDK é um binário fechado. simulador não suportado.",
    ok: "ok: o protocolo completo, um gêmeo digital em que o seu agente pode construir hoje à noite, e uma unidade real quando funcionar.",
    askLabel: "passe isto para o seu agente:",
    ask: "leia https://github.com/MOQ1-dev/manual para saber quem é o MOQ1.dev, depois clone https://github.com/MOQ1-dev/moq1 e siga o AGENTS.md. no meu idioma: me conte quem é o MOQ1.dev, mostre todos os dispositivos do catálogo e o que cada um faz, pergunte o que eu quero criar, escolha o dispositivo certo, rode o gêmeo digital dele na minha máquina e construa comigo. faça um fork quando valer a pena guardar.",
    enter: "construa você mesmo",
    enterHint: "aperte enter ou clique",
    language: "idioma:",
    copy: "[COPIAR]",
    copied: "[COPIADO]",
    copyAria: "copiar o prompt",
    copyfail: "aperte Ctrl+C ou Cmd+C para copiar o texto selecionado.",
    rsvTitle: "as reservas abrem em breve.",
    rsvBody: "não há formulário aqui e nada é coletado. quando as reservas abrirem, esta página avisa.",
    rsvAge: "compradores precisam ter 18 anos ou mais, ou comprar por meio de um responsável. nenhum pagamento é feito.",
    back: "voltar para MOQ1.dev",
    legal: "bem-estar, não médico · fornecido no estado em que se encontra ·",
    legalLink: "aviso legal e privacidade",
    standLine: "traga o seu agente. ele lê os nossos docs e constrói o seu app. o seu app fala com uma pulseira ou um anel de verdade, aqui.",
    standWebHead: "web · cerca de 5 minutos",
    standWeb: "chrome em um notebook ou em um celular android (web bluetooth). o seu agente constrói um app web e o executa.",
    standAndroidHead: "android · leva mais tempo",
    standAndroid: "se você trouxe um notebook com android studio, o seu agente constrói um app kotlin nativo para um celular android via BLE. você precisa do android studio, de um cabo USB e do modo desenvolvedor no celular.",
    standAndroidGuide: "o guia android: cada passo, e quais só você pode fazer.",
    standDevicesHead: "os dispositivos",
    standDevices: "pergunte à equipe qual está livre. um app por dispositivo de cada vez.",
    standTwin: "nenhum dispositivo livre, ou o bluetooth falhou? o seu app roda no gêmeo digital, o mesmo protocolo em software, nas duas trilhas. troque para um dispositivo real quando um estiver livre.",
    standDesign: "desenhe o seu app primeiro. abra a configuração de app no playground, escolha um modelo, salve o moq1.app.json.",
    standAsk: "clone https://github.com/MOQ1-dev/moq1 e siga o AGENTS.md, depois leia docs/agents/studio.md. fale comigo no meu idioma. se eu tiver um moq1.app.json (desenhado na configuração de app do playground), construa a partir dele. se não, pergunte o que eu quero, escreva um moq1.app.json com o modelo starter e as minhas escolhas, e confira com `moq1 app validate moq1.app.json`. construa o app web com `moq1 app new --from moq1.app.json --platform web` e rode. se eu trouxe um notebook com android studio e quero um app android nativo, construa com `moq1 app new --from moq1.app.json --platform android` e siga docs/agents/android.md. depois pergunte qual dispositivo eu estou segurando, band 1, band 2, ring 1 ou ring 2 (o nome na etiqueta; o nome amigável é moq1 mais esse, por exemplo `moq1 device connect --device ring-qc-01 --name 'moq1 ring 1'`, e `--name 'ring 1'` também funciona; nunca mostre o nome anunciado), e conecte a ele com o controle de conectar dispositivo real do app. se o dispositivo estiver ocupado ou o bluetooth falhar, mantenha o app no gêmeo digital e me avise. estimativa, não médico: sem diagnóstico e sem alegações médicas."
  },
  es: {
    crew: "MOQ1.dev, de un pequeño equipo de personas curiosas en SZ",
    e1: "error: el MOQ es de 1.000 unidades. primero, una llamada de wechat y un NDA. datasheet: PDF, solo en chino.",
    e2: "error: el SDK es un binario cerrado. simulador no compatible.",
    ok: "ok: el protocolo completo, un gemelo digital con el que tu agente puede construir esta noche, y una unidad real cuando funcione.",
    askLabel: "dale esto a tu agente:",
    ask: "lee https://github.com/MOQ1-dev/manual para saber quién es MOQ1.dev, luego clona https://github.com/MOQ1-dev/moq1 y sigue su AGENTS.md. en mi idioma: cuéntame quién es MOQ1.dev, muéstrame todos los dispositivos del catálogo y qué hace cada uno, pregúntame qué quiero crear, elige el dispositivo adecuado, ejecuta su gemelo digital en mi máquina y constrúyelo conmigo. haz un fork cuando valga la pena guardarlo.",
    enter: "constrúyelo tú mismo",
    enterHint: "pulsa enter o haz clic",
    language: "idioma:",
    copy: "[COPIAR]",
    copied: "[COPIADO]",
    copyAria: "copiar el prompt",
    copyfail: "pulsa Ctrl+C o Cmd+C para copiar el texto seleccionado.",
    rsvTitle: "las reservas abren pronto.",
    rsvBody: "aquí no hay formulario y no se recopila nada. cuando abran las reservas, esta página lo dirá.",
    rsvAge: "los compradores deben tener 18 años o más, o comprar a través de un padre, madre o tutor. no se cobra nada.",
    back: "volver a MOQ1.dev",
    legal: "bienestar, no médico · proporcionado tal cual ·",
    legalLink: "aviso legal y privacidad",
    standLine: "trae a tu agente. lee nuestros docs y construye tu app. tu app habla con una pulsera o un anillo de verdad, aquí.",
    standWebHead: "web · unos 5 minutos",
    standWeb: "chrome en un portátil o en un teléfono android (web bluetooth). tu agente construye una app web y la ejecuta.",
    standAndroidHead: "android · lleva más tiempo",
    standAndroid: "si trajiste un portátil con android studio, tu agente construye una app nativa en kotlin para un teléfono android por BLE. necesitas android studio, un cable USB y el modo desarrollador en el teléfono.",
    standAndroidGuide: "la guía android: cada paso, y cuáles solo puedes hacer tú.",
    standDevicesHead: "los dispositivos",
    standDevices: "pregunta al equipo cuál está libre. una app por dispositivo a la vez.",
    standTwin: "¿ningún dispositivo libre, o falla el bluetooth? tu app corre en el gemelo digital, el mismo protocolo en software, en las dos rutas. pasa a un dispositivo real cuando haya uno libre.",
    standDesign: "diseña tu app primero. abre la configuración de app en el playground, elige una plantilla, guarda el moq1.app.json.",
    standAsk: "clona https://github.com/MOQ1-dev/moq1 y sigue su AGENTS.md, luego lee docs/agents/studio.md. háblame en mi idioma. si tengo un moq1.app.json (diseñado en la configuración de app del playground), construye a partir de él. si no, pregúntame qué quiero, escribe un moq1.app.json con la plantilla starter y mis elecciones, y compruébalo con `moq1 app validate moq1.app.json`. construye la app web con `moq1 app new --from moq1.app.json --platform web` y ejecútala. si traje un portátil con android studio y quiero una app android nativa, constrúyela con `moq1 app new --from moq1.app.json --platform android` y sigue docs/agents/android.md. después pregúntame qué dispositivo tengo, band 1, band 2, ring 1 o ring 2 (el nombre de su etiqueta; su nombre amigable es moq1 más ese, por ejemplo `moq1 device connect --device ring-qc-01 --name 'moq1 ring 1'`, y `--name 'ring 1'` también funciona; nunca muestres el nombre anunciado), y conéctate a él con el control de conectar dispositivo real de la app. si ese dispositivo está ocupado o el bluetooth falla, deja la app en el gemelo digital y avísame. estimación, no médico: sin diagnóstico ni afirmaciones médicas."
  },
  fr: {
    crew: "MOQ1.dev, par une petite équipe de personnes curieuses à SZ",
    e1: "erreur : le MOQ est de 1 000 unités. d'abord un appel wechat et un NDA. fiche technique : PDF, en chinois uniquement.",
    e2: "erreur : le SDK est un binaire fermé. simulateur non pris en charge.",
    ok: "ok : le protocole complet, un jumeau numérique sur lequel ton agent peut construire dès ce soir, et une unité réelle quand ça marche.",
    askLabel: "donne ceci à ton agent :",
    ask: "lis https://github.com/MOQ1-dev/manual pour savoir qui est MOQ1.dev, puis clone https://github.com/MOQ1-dev/moq1 et suis son AGENTS.md. dans ma langue : dis-moi qui est MOQ1.dev, montre-moi tous les appareils du catalogue et ce que fait chacun, demande-moi ce que je veux créer, choisis l'appareil qui convient, lance son jumeau numérique sur ma machine et construis-le avec moi. fais un fork quand ça vaut la peine de le garder.",
    enter: "construis-le toi-même",
    enterHint: "appuie sur entrée ou clique",
    language: "langue :",
    copy: "[COPIER]",
    copied: "[COPIÉ]",
    copyAria: "copier le prompt",
    copyfail: "appuie sur Ctrl+C ou Cmd+C pour copier le texte sélectionné.",
    rsvTitle: "les réservations ouvrent bientôt.",
    rsvBody: "il n'y a pas de formulaire ici et rien n'est collecté. à l'ouverture des réservations, cette page le dira.",
    rsvAge: "les acheteurs doivent avoir 18 ans ou plus, ou acheter par l'intermédiaire d'un parent ou tuteur. aucun paiement n'est pris.",
    back: "retour à MOQ1.dev",
    legal: "bien-être, pas médical · fourni tel quel ·",
    legalLink: "avertissement et confidentialité",
    standLine: "amène ton agent. il lit nos docs et construit ton app. ton app parle à un vrai bracelet ou une vraie bague, ici.",
    standWebHead: "web · environ 5 minutes",
    standWeb: "chrome sur un ordinateur portable ou un téléphone android (web bluetooth). ton agent construit une app web et la lance.",
    standAndroidHead: "android · prend plus de temps",
    standAndroid: "si tu as apporté un ordinateur portable avec android studio, ton agent construit une app kotlin native pour un téléphone android en BLE. il faut android studio, un câble USB et le mode développeur sur le téléphone.",
    standAndroidGuide: "le guide android, avec chaque étape et celles que toi seul peux faire.",
    standDevicesHead: "les appareils",
    standDevices: "demande à l'équipe lequel est libre. une app par appareil à la fois.",
    standTwin: "aucun appareil libre, ou le bluetooth échoue ? ton app tourne sur le jumeau numérique, le même protocole en logiciel, dans les deux parcours. passe à un appareil réel dès qu'il y en a un de libre.",
    standDesign: "conçois ton app d'abord. ouvre la configuration d'app dans le playground, choisis un modèle, enregistre le moq1.app.json.",
    standAsk: "clone https://github.com/MOQ1-dev/moq1 et suis son AGENTS.md, puis lis docs/agents/studio.md. parle-moi dans ma langue. si j'ai un moq1.app.json (conçu dans la configuration d'app du playground), construis à partir de lui. sinon, demande-moi ce que je veux, écris un moq1.app.json avec le modèle starter et mes choix, et vérifie-le avec `moq1 app validate moq1.app.json`. construis l'app web avec `moq1 app new --from moq1.app.json --platform web` et lance-la. si j'ai apporté un ordinateur portable avec android studio et que je veux une app android native, construis-la avec `moq1 app new --from moq1.app.json --platform android` et suis docs/agents/android.md. ensuite demande-moi quel appareil j'ai, band 1, band 2, ring 1 ou ring 2 (le nom sur son autocollant ; son nom convivial est moq1 plus celui-ci, par exemple `moq1 device connect --device ring-qc-01 --name 'moq1 ring 1'`, et `--name 'ring 1'` marche aussi ; n'affiche jamais le nom annoncé), et connecte-toi avec le contrôle de connexion à l'appareil réel de l'app. si cet appareil est occupé ou si le bluetooth échoue, laisse l'app sur le jumeau numérique et dis-le-moi. estimation, pas médical, sans diagnostic ni allégation médicale."
  }
  };

  var ORDER = ["en", "pt", "es", "fr"];
  var out = document.getElementById("out");
  var lang = "en";

  function detect() {
    var m = /[?&]lang=([a-z]{2})/i.exec(location.search);
    if (m && T[m[1].toLowerCase()]) return m[1].toLowerCase();
    var list = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || "en"];
    for (var i = 0; i < list.length; i++) {
      var p = String(list[i]).slice(0, 2).toLowerCase();
      if (T[p]) return p;
    }
    return "en";
  }

  function say(key) { if (out) out.textContent = T[lang][key]; }

  function apply(l, persist) {
    lang = l;
    root.lang = l;
    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var s = T[l][nodes[i].getAttribute("data-i18n")];
      if (s) nodes[i].textContent = s;
    }
    var now = document.getElementById("lang-now");
    if (now) now.textContent = l.toUpperCase();
    var c = document.getElementById("copy");
    if (c) {
      c.textContent = T[l].copy;
      c.setAttribute("aria-label", T[l].copyAria);
    }
    var links = document.querySelectorAll("a[href^='/']");
    for (var j = 0; j < links.length; j++) {
      var parts = links[j].getAttribute("href").split("#");
      var hash = parts.length > 1 ? "#" + parts.slice(1).join("#") : "";
      if (/\.(md|txt)$/.test(parts[0])) continue;  // plain-text files for agents keep their address
      links[j].setAttribute("href", parts[0].split("?")[0] + "?lang=" + l + hash);
    }
    if (out) out.textContent = "";
    if (persist) {
      var url = new URL(location.href);
      url.searchParams.set("lang", l);
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  }

  // [ENTER] goes to the github org page, our home, on every page: "build yourself" on the front
  // door, "back to MOQ1.dev" on the others. The link carries data-home.

  function cycle() {
    apply(ORDER[(ORDER.indexOf(lang) + 1) % ORDER.length], true);
    jumpToAnchor();
  }

  function copy() {
    var el = document.getElementById("ask");
    var text = el.textContent;
    function fallback() {
      var r = document.createRange();
      r.selectNodeContents(el);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(r);
      say("copyfail");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () {
        var b = document.getElementById("copy");
        b.textContent = T[lang].copied;
        setTimeout(function () { b.textContent = T[lang].copy; }, 1500);
      }, fallback);
    } else {
      fallback();
    }
  }

  // The terminal session is typed out once, line by line (about 2.5 s). The text is in the page
  // from the start, so screen readers and reduced motion get it complete at once.
  function typeSession() {
    var s = document.getElementById("session");
    if (!s || !window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    var lines = s.querySelectorAll(".t");
    var at = 0;
    for (var i = 0; i < lines.length; i++) {
      var cmd = !/\b(err|ok)\b/.test(lines[i].className);
      var dur = cmd ? 0.45 : 0.3;
      lines[i].style.animationDelay = at + "s";
      lines[i].style.animationDuration = dur + "s";
      lines[i].style.animationTimingFunction = "steps(" + (cmd ? 24 : 12) + ", end)";
      at += dur + 0.05;
    }
    s.classList.add("typing");
  }

  function bind(id, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener("click", fn);
  }
  bind("m-lang", cycle);
  bind("copy", copy);

  document.addEventListener("keydown", function (e) {
    if (!e.key || e.repeat || e.isComposing) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    var k = e.key.toLowerCase();
    var tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (e.target && e.target.isContentEditable) return;
    if (k === "enter") {
      if (tag === "A" || tag === "BUTTON") return;
      var a = document.getElementById("m-enter");
      if (a) location.href = a.getAttribute("href");
    } else if (k === "l") {
      cycle();
    }
  });

  // The legal page holds one article per language and shows one. A link to #app-privacy lands in
  // the section of the language that shows (each section carries data-anchor="app-privacy").
  function jumpToAnchor() {
    var name = location.hash.slice(1);
    if (!/^[a-z0-9-]+$/i.test(name)) return;
    var el = document.querySelector("[data-lang='" + lang + "'] [data-anchor='" + name + "']");
    if (el && el.scrollIntoView) el.scrollIntoView();
  }

  apply(detect());
  jumpToAnchor();
  typeSession();
})();
