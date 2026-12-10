<!-- translation-of: README.md @ 249ffd2b89ed9d63a9a9acae293a6ce9c2aee6b8 -->
<picture><source media="(prefers-color-scheme: dark)" srcset="brand/moq1-mark-white.svg"><img src="brand/moq1-mark-black.svg" alt="MOQ1" width="72" height="72"></picture>

# MOQ: 1.

[EN](README.md) · [PT](README.pt-BR.md) · ES · [FR](README.fr.md)

traducido del inglés; si hay diferencias, prevalece el inglés.

quieres construir tu propia pulsera inteligente. la fábrica pide 1.000 unidades y un NDA, y el SDK de ios es un binario cerrado.

aquí: el protocolo bluetooth completo en docs listos para agentes, un gemelo digital (twin) para que tu agente construya sobre él hoy mismo, y una unidad real cuando todo funcione. ¿necesitas 10.000? misma fábrica, mismo código.

**¿primera vez por aquí? empieza por el [manual](https://github.com/MOQ1-dev/manual).** explica todo el camino, desde la primera idea hasta una unidad real, en lenguaje sencillo.

```sh
git clone https://github.com/MOQ1-dev/moq1 && cd moq1
uvx --from . moq1 twin band-qc-01
uvx --from . moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43
```

el twin abre un panel en http://localhost:4242; las notas del inicio rápido están en [docs/es/overview.md](docs/es/overview.md).

## links

- [MOQ1.dev](https://github.com/MOQ1-dev): nuestra página de inicio en github, con todos los enlaces.
- [manual](https://github.com/MOQ1-dev/manual): la guía en lenguaje sencillo.
- [playground](https://moq1.dev/playground/?lang=es): el twin y la app en tu navegador, nada que instalar.
- agentes: [AGENTS.md](AGENTS.md) y [prompts/](prompts/README.es.md).
- más: [docs/es/overview.md](docs/es/overview.md) (cómo funciona, white-label, cómo pedir, contribuir, licencia).

## dispositivos

consulta la lista completa, generada a partir de los metadatos, en [CATALOG.md](CATALOG.md). por
ahora: [band-qc-01](devices/band/band-qc-01/) (pulsera sin pantalla, solo el twin) y
[ring-qc-01](devices/ring/ring-qc-01/) (anillo inteligente, solo el twin). las gafas vienen en
camino.

legal: bienestar, no médico · proporcionado tal cual · [aviso legal](https://github.com/MOQ1-dev/manual/blob/main/translations/es/7%20-%20disclaimer.md) · [privacidad](https://github.com/MOQ1-dev/manual/blob/main/translations/es/8%20-%20privacy.md)
