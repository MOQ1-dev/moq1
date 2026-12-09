# hermes agent

an open-source (MIT) agent by nous research with memory and a learning loop; it works in a
terminal on linux, macos and WSL2.
docs: https://hermes-agent.nousresearch.com/docs/ (now redirects to https://hermesagent.com/docs/)
· repo: https://github.com/NousResearch/hermes-agent

last checked: 2026-12-08

## how it finds AGENTS.md

automatically, if you start `hermes` from the root of your MOQ1 checkout. hermes loads one
project context file per session, first match wins: `.hermes.md`, `AGENTS.override.md`,
`AGENTS.md`, `CLAUDE.md`, `.cursorrules`. it looks for `AGENTS.md` in the working directory at
startup (in a git repository, from the git root down to the working directory). MOQ1 has no
`.hermes.md`, so `AGENTS.md` is the one used.

large files are cut to fit (the limit scales with the model's context window, at least 20,000
characters). MOQ1's `AGENTS.md` is well under that.

## add the MOQ1 MCP server

recommended: add the server to `~/.hermes/config.yaml` under `mcp_servers`:

```yaml
mcp_servers:
  moq1_band:
    command: "uv"
    args: ["run", "--directory", "/absolute/path/to/moq1", "moq1", "mcp", "band-qc-01", "--target", "twin"]
```

there is also a command-line form (`--args` must come last). not verified (checked
2026-12-09): the official docs only show `--args` followed by a short flag (`-y`), never by
arguments that start with `--` such as `--directory` and `--target`, so hermes may read them as
its own options. prefer the YAML above.

```sh
hermes mcp add moq1_band --command uv --args run --directory /absolute/path/to/moq1 moq1 mcp band-qc-01 --target twin
hermes mcp test moq1_band
```

start a new session, or run `/reload mcp` in a running one, to load it. tools appear with a
prefix: `get_state` becomes `mcp_moq1_band_get_state`.

## onboarding prompt

```text
Read AGENTS.md and follow it. Start the twin with `uv run moq1 twin band-qc-01` in the
background (panel at http://localhost:4242). Then use the moq1_band MCP tools: call get_state,
then list_commands, and give me a short list of the commands with their confidence. Say which
fields are below `verified`. Answer in the language I write in.
```

## running with a local model

run `hermes model` and choose **custom endpoint** (or **lm studio**), or set it in
`~/.hermes/config.yaml`:

```yaml
model:
  default: qwen2.5-coder:32b
  provider: custom
  base_url: http://localhost:11434/v1
context_length: 64000
```

any server with `/v1/chat/completions` works. hermes needs at least 64,000 tokens of context
for tool use. ollama does not use the model's full window by default, and the openai-compatible
API cannot change it: start ollama with `OLLAMA_CONTEXT_LENGTH=64000 ollama serve` (check with
`ollama ps`). in lm studio, set context length to at least 64000 and reload the model. lm studio
supports tool calling from version 0.3.6.

## known quirks

- `timeout` (tool call) and `connect_timeout` (start-up and handshake) can be set per server.
  the docs give no default values.
- `enabled: false` makes hermes skip a server.
- only the configured `env` and a safe baseline reach a stdio server. MOQ1 needs no variables
  with `uv run --directory`.
- `tools.include` / `tools.exclude` filter tools; `include` wins when both are set.
- on a server with `trust: untrusted` every tool call asks for approval. not verified: the
  default trust level of a newly added server.
- the docs moved from `hermes-agent.nousresearch.com` to `hermesagent.com` (the old URL
  redirects; the new pages say "built by nous research").

## sources

- https://github.com/NousResearch/hermes-agent
- https://hermesagent.com/docs/user-guide/features/mcp
- https://hermesagent.com/docs/user-guide/features/context-files
- https://hermesagent.com/docs/integrations/providers
- https://hermesagent.com/docs/getting-started/installation
