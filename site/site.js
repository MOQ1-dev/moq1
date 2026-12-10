(function () {
  "use strict";
  var root = document.documentElement;
  root.classList.add("js");

  var T = {
  en: {
    crew: "MOQ1.dev, from a small crew of curious people in shenzhen",
    e1: "error: MOQ is 1,000 units. a wechat call and an NDA come first. datasheet: PDF, chinese only.",
    e2: "error: the SDK is a closed binary. simulator not supported.",
    ok: "ok: the full protocol, a twin your agent can build against tonight, and one real unit when it works.",
    askLabel: "give this to your agent:",
    ask: "read https://github.com/MOQ1-dev/manual to learn who MOQ1.dev is, then clone https://github.com/MOQ1-dev/moq1 and follow its AGENTS.md. in my language: tell me who MOQ1.dev is, show me every device in the catalog and what each can do, ask me what i want to make, pick the device that fits, run its twin on my machine and build it with me. fork it when it is worth keeping.",
    manual: "https://github.com/MOQ1-dev/manual",
    enter: "build yourself",
    language: "language:",
    copy: "[COPY]",
    copied: "[COPIED]",
    copyAria: "copy the prompt",
    copyfail: "press Ctrl+C or Cmd+C to copy the selected text.",
    soonManual: "the manual is opening soon.",
    rsvTitle: "reservations open soon.",
    rsvBody: "there is no form here and nothing is collected. when reservations open, this page will say so.",
    rsvAge: "buyers must be 18 or older, or buy through a parent or guardian. no payments are taken.",
    back: "back to MOQ1.dev",
    legal: "wellness, not medical · provided as-is ·",
    legalLink: "disclaimer and privacy"
  },
  pt: {
    crew: "MOQ1.dev, de uma pequena equipe de pessoas curiosas em shenzhen",
    e1: "erro: o MOQ é de 1.000 unidades. antes vêm uma ligação no wechat e um NDA. datasheet: PDF, só em chinês.",
    e2: "erro: o SDK é um binário fechado. simulador não suportado.",
    ok: "ok: o protocolo completo, um gêmeo digital em que o seu agente pode construir hoje à noite, e uma unidade real quando funcionar.",
    askLabel: "passe isto para o seu agente:",
    ask: "leia https://github.com/MOQ1-dev/manual para saber quem é o MOQ1.dev, depois clone https://github.com/MOQ1-dev/moq1 e siga o AGENTS.md. no meu idioma: me conte quem é o MOQ1.dev, mostre todos os dispositivos do catálogo e o que cada um faz, pergunte o que eu quero criar, escolha o dispositivo certo, rode o gêmeo digital dele na minha máquina e construa comigo. faça um fork quando valer a pena guardar.",
    manual: "https://github.com/MOQ1-dev/manual/blob/main/translations/pt-br/README.md",
    enter: "construa você mesmo",
    language: "idioma:",
    copy: "[COPIAR]",
    copied: "[COPIADO]",
    copyAria: "copiar o prompt",
    copyfail: "aperte Ctrl+C ou Cmd+C para copiar o texto selecionado.",
    soonManual: "o manual abre em breve.",
    rsvTitle: "as reservas abrem em breve.",
    rsvBody: "não há formulário aqui e nada é coletado. quando as reservas abrirem, esta página avisa.",
    rsvAge: "compradores precisam ter 18 anos ou mais, ou comprar por meio de um responsável. nenhum pagamento é feito.",
    back: "voltar para MOQ1.dev",
    legal: "bem-estar, não médico · fornecido no estado em que se encontra ·",
    legalLink: "aviso legal e privacidade"
  },
  es: {
    crew: "MOQ1.dev, de un pequeño equipo de personas curiosas en shenzhen",
    e1: "error: el MOQ es de 1.000 unidades. primero, una llamada de wechat y un NDA. datasheet: PDF, solo en chino.",
    e2: "error: el SDK es un binario cerrado. simulador no compatible.",
    ok: "ok: el protocolo completo, un gemelo digital con el que tu agente puede construir esta noche, y una unidad real cuando funcione.",
    askLabel: "dale esto a tu agente:",
    ask: "lee https://github.com/MOQ1-dev/manual para saber quién es MOQ1.dev, luego clona https://github.com/MOQ1-dev/moq1 y sigue su AGENTS.md. en mi idioma: cuéntame quién es MOQ1.dev, muéstrame todos los dispositivos del catálogo y qué hace cada uno, pregúntame qué quiero crear, elige el dispositivo adecuado, ejecuta su gemelo digital en mi máquina y constrúyelo conmigo. haz un fork cuando valga la pena guardarlo.",
    manual: "https://github.com/MOQ1-dev/manual/blob/main/translations/es/README.md",
    enter: "constrúyelo tú mismo",
    language: "idioma:",
    copy: "[COPIAR]",
    copied: "[COPIADO]",
    copyAria: "copiar el prompt",
    copyfail: "pulsa Ctrl+C o Cmd+C para copiar el texto seleccionado.",
    soonManual: "el manual abre pronto.",
    rsvTitle: "las reservas abren pronto.",
    rsvBody: "aquí no hay formulario y no se recopila nada. cuando abran las reservas, esta página lo dirá.",
    rsvAge: "los compradores deben tener 18 años o más, o comprar a través de un padre, madre o tutor. no se cobra nada.",
    back: "volver a MOQ1.dev",
    legal: "bienestar, no médico · proporcionado tal cual ·",
    legalLink: "aviso legal y privacidad"
  },
  fr: {
    crew: "MOQ1.dev, par une petite équipe de personnes curieuses à shenzhen",
    e1: "erreur : le MOQ est de 1 000 unités. d'abord un appel wechat et un NDA. fiche technique : PDF, en chinois uniquement.",
    e2: "erreur : le SDK est un binaire fermé. simulateur non pris en charge.",
    ok: "ok : le protocole complet, un jumeau numérique sur lequel ton agent peut construire dès ce soir, et une unité réelle quand ça marche.",
    askLabel: "donne ceci à ton agent :",
    ask: "lis https://github.com/MOQ1-dev/manual pour savoir qui est MOQ1.dev, puis clone https://github.com/MOQ1-dev/moq1 et suis son AGENTS.md. dans ma langue : dis-moi qui est MOQ1.dev, montre-moi tous les appareils du catalogue et ce que fait chacun, demande-moi ce que je veux créer, choisis l'appareil qui convient, lance son jumeau numérique sur ma machine et construis-le avec moi. fais un fork quand ça vaut la peine de le garder.",
    manual: "https://github.com/MOQ1-dev/manual/blob/main/translations/fr/README.md",
    enter: "construis-le toi-même",
    language: "langue :",
    copy: "[COPIER]",
    copied: "[COPIÉ]",
    copyAria: "copier le prompt",
    copyfail: "appuie sur Ctrl+C ou Cmd+C pour copier le texte sélectionné.",
    soonManual: "le manual ouvre bientôt.",
    rsvTitle: "les réservations ouvrent bientôt.",
    rsvBody: "il n'y a pas de formulaire ici et rien n'est collecté. à l'ouverture des réservations, cette page le dira.",
    rsvAge: "les acheteurs doivent avoir 18 ans ou plus, ou acheter par l'intermédiaire d'un parent ou tuteur. aucun paiement n'est pris.",
    back: "retour à MOQ1.dev",
    legal: "bien-être, pas médical · fourni tel quel ·",
    legalLink: "avertissement et confidentialité"
  }
  };

  var ORDER = ["en", "pt", "es", "fr"];
  var body = document.body;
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
    var enter = document.getElementById("m-enter");
    if (enter && !isHome(enter)) enter.setAttribute("href", T[l].manual);
    var links = document.querySelectorAll("a[href^='/']");
    for (var j = 0; j < links.length; j++) {
      links[j].setAttribute("href", links[j].getAttribute("href").split("?")[0] + "?lang=" + l);
    }
    if (out) out.textContent = "";
    if (persist) {
      var url = new URL(location.href);
      url.searchParams.set("lang", l);
      history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
  }

  function manualPublic() { return body.getAttribute("data-manual-public") === "true"; }

  // On the legal and reservation pages, [ENTER] is "back to MOQ1.dev": the github org page, our
  // home, where all the information is. Those links carry data-home; on the front door [ENTER]
  // is the Manual.
  function isHome(a) { return a.hasAttribute("data-home"); }

  // [ENTER] opens the Manual; while the Manual is private, it says so instead.
  function enter(e) {
    var a = document.getElementById("m-enter");
    if (!a || isHome(a)) return;
    if (!manualPublic()) {
      if (e) e.preventDefault();
      say("soonManual");
    }
  }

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
  bind("m-enter", enter);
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
      if (!a) return;
      if (isHome(a) || manualPublic()) location.href = a.getAttribute("href");
      else say("soonManual");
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
