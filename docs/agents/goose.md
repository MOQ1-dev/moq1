# goose

an open-source (Apache-2.0) AI agent for the terminal and desktop, part of the agentic AI
foundation at the linux foundation. it calls MCP servers "extensions".
docs: https://goose-docs.ai/ · repo: https://github.com/aaif-goose/goose

last checked: 2026-12-08

## how it finds AGENTS.md

automatically. by default goose loads `AGENTS.md` and `.goosehints` from your working directory
up to the repository root when a session starts, plus the same names in `~/.config/goose/`.
start goose from the root of your MOQ1 checkout.

to change the names, set `CONTEXT_FILE_NAMES` to a JSON array, for example
`export CONTEXT_FILE_NAMES='["AGENTS.md", ".goosehints"]'`.

## add the MOQ1 MCP server

config file: `~/.config/goose/config.yaml` on macos and linux,
`%APPDATA%\Block\goose\config\config.yaml` on windows. add an entry under `extensions`:

```yaml
extensions:
  moq1-band:
    type: stdio
    name: moq1-band
    enabled: true
    cmd: uv
    args: ["run", "--directory", "/absolute/path/to/moq1", "moq1", "mcp", "band-qc-01", "--target", "twin"]
    envs: {}
    timeout: 300
```

or run `goose configure`, choose **add extension**, then **command-line extension**, and give
it the name `moq1-band`, the command
`uv run --directory /absolute/path/to/moq1 moq1 mcp band-qc-01 --target twin` and a timeout.

for one session only, without saving anything:

```sh
goose session --with-extension "uv run --directory /absolute/path/to/moq1 moq1 mcp band-qc-01 --target twin"
```

## onboarding prompt

```text
Read AGENTS.md and follow it. Start the twin with `uv run moq1 twin band-qc-01` in the
background (panel at http://localhost:4242). Then use the moq1-band extension: call get_state,
then list_commands, and give me a short list of the commands with their confidence. Say which
fields are below `verified`. Answer in the language I write in.
```

## running with a local model

run `goose configure`, choose **configure providers**, then:

- **ollama:** enter the host (default `localhost:11434`; for another machine set
  `OLLAMA_HOST=http://{host}:{port}`) and the model name.
- **lm studio:** enter the model name shown in lm studio's server panel and skip the API key.
  lm studio serves on `http://localhost:1234` by default.
- **other openai-compatible servers:** use the openai provider and set `OPENAI_HOST` (and
  `OPENAI_BASE_PATH` if the path is not `v1/chat/completions`).

goose relies on tool calling. a model without it can only chat, and all extensions must be
off, so the MOQ1 server cannot be used. the goose docs warn that ollama's default context of
4096 tokens is likely too low; raise it with `OLLAMA_CONTEXT_LENGTH`.

## known quirks

- goose runs autonomously by default: with the developer extension it can run commands and
  edit files without asking. set a permission mode if you want approvals.
- `GOOSE_PROVIDER` and `GOOSE_MODEL` environment variables override the config file.
- extension `timeout` is in seconds. the docs give no default; their examples use 300.
- older docs and many third-party pages use `block.github.io/goose` and other YAML shapes. use
  the shape above, from the current config file reference.

## sources

- https://github.com/aaif-goose/goose
- https://goose-docs.ai/docs/guides/config-files
- https://goose-docs.ai/docs/guides/context-engineering/using-goosehints
- https://goose-docs.ai/docs/getting-started/using-extensions
- https://goose-docs.ai/docs/getting-started/providers
