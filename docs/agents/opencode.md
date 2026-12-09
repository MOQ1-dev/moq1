# opencode

an open-source (MIT) coding agent for the terminal, desktop and web.
docs: https://opencode.ai/docs/ · repo: https://github.com/anomalyco/opencode

last checked: 2026-12-08

## how it finds AGENTS.md

automatically. start opencode from the root of your MOQ1 checkout and it reads `AGENTS.md`
there (it also reads `AGENTS.md` in each parent directory up to your home directory, and a
global `~/.config/opencode/AGENTS.md`). in a directory with no `AGENTS.md` it falls back to
`CLAUDE.md`. in MOQ1 both names point to the same file, so nothing to do.

`OPENCODE_DISABLE_PROJECT_CONFIG=1` turns off project `AGENTS.md` discovery; do not set it here.

## add the MOQ1 MCP server

opencode reads `opencode.json` or `opencode.jsonc`, globally from `~/.config/opencode/` or per
project. put the server in the global file so you do not change the MOQ1 checkout:

```jsonc
// ~/.config/opencode/opencode.jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "moq1-band": {
        "type": "local",
        "command": ["uv", "run", "--directory", "/absolute/path/to/moq1", "moq1", "mcp", "band-qc-01", "--target", "twin"],
        "protocol": "legacy"
      }
    }
  }
}
```

or from the command line:

```sh
opencode mcp add moq1-band --global -- uv run --directory /absolute/path/to/moq1 moq1 mcp band-qc-01 --target twin
opencode mcp list
```

`"protocol": "legacy"` is there because the MOQ1 server speaks MCP revisions up to 2025-06-18.
opencode docs say servers older than the 2026-07-28 revision should set it; otherwise opencode
probes them with an extra process first. the CLI route does not set it; add it to the file by hand.

## onboarding prompt

```text
Read AGENTS.md and follow it. Start the twin with `uv run moq1 twin band-qc-01` in the
background (panel at http://localhost:4242). Then use the moq1-band MCP tools: call get_state,
then list_commands, and give me a short list of the commands with their confidence. Say which
fields are below `verified`. Answer in the language I write in.
```

## running with a local model

opencode finds a local ollama server at `http://127.0.0.1:11434` and lm studio at
`http://127.0.0.1:1234/v1` on its own; start the server, load a model, and pick it in `/models`.
for a remote server, set the base URL (with `/v1`) in the config:

```jsonc
"providers": {
  "ollama": { "settings": { "baseURL": "http://gpu-host:11434/v1" } }
}
```

not verified: whether tool calling works for a given ollama or lm studio model. the opencode docs
do not say, and they give no context-window setting for ollama. see the caveats in
[README.md](README.md#running-agents-with-open-local-models).

## known quirks

- use `"disabled": true` to keep a server configured but off. there is no `enabled` key.
- environment values use `{env:NAME}`; `$NAME` is not expanded inside JSON strings.
- default timeouts: 30 s to start a server, 30 s to list its tools. the first `uv run` may
  build the environment; run `uv sync` in the checkout once beforehand.
- `codemode` is on by default: the model reaches MCP tools through code mode. set
  `"codemode": false` on the server to expose the nine tools directly.
- a project config with the same server name replaces the whole server entry.
- MCP tools use model context; add only the servers you need.
- not verified: the config shape in older opencode releases. the docs above describe the
  current one (`mcp.servers`).

## sources

- https://opencode.ai/docs/
- https://opencode.ai/docs/rules/
- https://opencode.ai/docs/config/
- https://opencode.ai/docs/mcp-servers/
- https://opencode.ai/docs/providers/
- https://github.com/anomalyco/opencode
