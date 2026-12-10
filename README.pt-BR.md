<!-- translation-of: README.md @ 249ffd2b89ed9d63a9a9acae293a6ce9c2aee6b8 -->
<picture><source media="(prefers-color-scheme: dark)" srcset="brand/moq1-mark-white.svg"><img src="brand/moq1-mark-black.svg" alt="MOQ1" width="72" height="72"></picture>

# MOQ: 1.

[EN](README.md) · PT · [ES](README.es.md) · [FR](README.fr.md)

traduzido do inglês; se houver diferença, vale o inglês.

você quer criar a sua própria pulseira inteligente. a fábrica exige 1.000 unidades e um NDA, e o SDK para ios é um binário fechado.

aqui: o protocolo bluetooth completo em docs prontos para agentes, um gêmeo digital (twin) para o seu agente construir em cima ainda hoje, e uma unidade real quando tudo funcionar. precisa de 10.000? mesma fábrica, mesmo código.

**primeira vez por aqui? comece pelo [manual](https://github.com/MOQ1-dev/manual).** ele explica o caminho inteiro, da primeira ideia até uma unidade real, em linguagem simples.

```sh
git clone https://github.com/MOQ1-dev/moq1 && cd moq1
uvx --from . moq1 twin band-qc-01
uvx --from . moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43
```

o twin abre um painel em http://localhost:4242; as notas do início rápido estão em [docs/pt-BR/overview.md](docs/pt-BR/overview.md).

## links

- [MOQ1.dev](https://github.com/MOQ1-dev): a nossa página inicial no github, com todos os links.
- [manual](https://github.com/MOQ1-dev/manual): o guia em linguagem simples.
- [playground](https://moq1.dev/playground/?lang=pt): o twin e o app no seu navegador, nada para instalar.
- agentes: [AGENTS.md](AGENTS.md) e [prompts/](prompts/README.pt-BR.md).
- mais: [docs/pt-BR/overview.md](docs/pt-BR/overview.md) (como funciona, white-label, como pedir, contribuir, licença).

## dispositivos

veja a lista completa, gerada a partir dos metadados, em [CATALOG.md](CATALOG.md). por enquanto:
[band-qc-01](devices/band/band-qc-01/) (pulseira sem tela, só o twin) e
[ring-qc-01](devices/ring/ring-qc-01/) (anel inteligente, só o twin). os óculos estão a caminho.

legal: bem-estar, não médico · fornecido no estado em que se encontra · [aviso legal](https://github.com/MOQ1-dev/manual/blob/main/translations/pt-br/7%20-%20disclaimer.md) · [privacidade](https://github.com/MOQ1-dev/manual/blob/main/translations/pt-br/8%20-%20privacy.md)
