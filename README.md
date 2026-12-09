<picture><source media="(prefers-color-scheme: dark)" srcset="brand/moq1-mark-white.svg"><img src="brand/moq1-mark-black.svg" alt="MOQ1" width="72" height="72"></picture>

# MOQ: 1.

EN · [PT](README.pt-BR.md) · [ES](README.es.md) · [FR](README.fr.md)

you want to build your own smart band. the factory wants 1,000 units and an NDA, and the ios SDK is a closed binary.

here: the full bluetooth protocol as agent-ready docs, a device twin your agent can build against tonight, and one real unit when it works. need 10,000? same factory, same code.

**new here? start with the [manual](https://github.com/MOQ1-dev/manual).** it explains the whole path, from first idea to a real unit, in plain language.

<!-- quickstart:start -->
```sh
git clone https://github.com/MOQ1-dev/moq1 && cd moq1
uvx --from . moq1 twin band-qc-01
uvx --from . moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43
```
<!-- quickstart:end -->

the twin opens a panel at http://localhost:4242; the notes for the quickstart are in [docs/overview.md](docs/overview.md).

## links

- [MOQ1.dev](https://github.com/MOQ1-dev): our home page on github, with every link.
- [manual](https://github.com/MOQ1-dev/manual): the plain-language guide.
- [playground](https://moq1.dev/playground/): the twin and the app in your browser, nothing to install.
- agents: [AGENTS.md](AGENTS.md) and [prompts/](prompts/README.md).
- more: [docs/overview.md](docs/overview.md) (how it works, white-label, ordering, contribute, license).

## devices

<!-- devices:start -->
| device | category | status |
|---|---|---|
| [band-qc-01](devices/band/band-qc-01/) | band | twin-only |
| [ring-qc-01](devices/ring/ring-qc-01/) | ring | twin-only |
<!-- devices:end -->

legal: wellness, not medical · provided as-is · [disclaimer](https://github.com/MOQ1-dev/manual/blob/main/7%20-%20Disclaimer.md) · [privacy](https://github.com/MOQ1-dev/manual/blob/main/8%20-%20Privacy.md)
