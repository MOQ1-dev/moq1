# codex cli

openai's coding agent for the terminal (command `codex`), open source under Apache-2.0.
official links: [repository](https://github.com/openai/codex),
[documentation](https://developers.openai.com/codex).

last checked: 2026-12-08

## how it finds AGENTS.md

codex reads `AGENTS.md` natively. nothing to set up.

- it builds the instruction chain once, when it starts. restart codex after you edit
  `AGENTS.md`.
- global level: in `~/.codex` (or `CODEX_HOME`) it reads `AGENTS.override.md` if it exists,
  otherwise `AGENTS.md`.
- project level: it starts at the project root (usually the git root) and walks down to the
  current directory. in each directory it takes at most one file: `AGENTS.override.md`, then
  `AGENTS.md`, then any names listed in `project_doc_fallback_filenames`.
- files are joined from the root down, so files closer to your current directory come later
  and win.
- the combined size is capped by `project_doc_max_bytes` (32 KiB by default). MOQ1's
  `AGENTS.md` is about 10 KB, so it fits.

start codex from the root of your MOQ1 clone and it reads `AGENTS.md` there.

## add the MOQ1 MCP server

with the CLI (options such as `--env` go before `--`; everything after `--` is the server
command):

```sh
codex mcp add moq1-band -- uv run --directory /absolute/path/to/moq1 moq1 mcp band-qc-01 --target twin
```

or by hand in `~/.codex/config.toml`:

```toml
[mcp_servers.moq1-band]
command = "uv"
args = ["run", "--directory", "/absolute/path/to/moq1", "moq1", "mcp", "band-qc-01", "--target", "twin"]
startup_timeout_sec = 60
```

a project file, `.codex/config.toml`, also works, but codex loads it only when you trust the
project.

check it with `codex mcp list`, or type `/mcp` inside codex to see active servers. for the real
band and the `uvx` variant, see [mcp.md](mcp.md).

## onboarding prompt

paste this as your first prompt:

```text
Read AGENTS.md in this repository and follow its rules. Then use the moq1-band MCP server:
call get_state (the server starts its own twin if none is running; the panel is at
http://localhost:4242), then list_commands, and give me a short table of the commands with
their confidence. Do not invent protocol bytes. Answer in my language.
```

## running with a local model

supported. codex can run against a local provider such as ollama or lm studio when you pass
`--oss`. pick the provider for one run with `--local-provider`, or set a default in
`~/.codex/config.toml`:

```toml
oss_provider = "ollama" # or "lmstudio"
```

if neither is set, the interactive CLI asks you to choose; `codex exec` exits with an error.
you can also define your own provider under `[model_providers.<id>]` with a `base_url` such as
`http://localhost:11434/v1`. a project `.codex/config.toml` cannot set `model_provider`; put it in your
user config.

not verified: how well any particular local model handles MOQ1's MCP tools.

## known quirks

- MCP servers have a 10 second startup timeout by default (`startup_timeout_sec`) and a 60
  second per-tool timeout (`tool_timeout_sec`). the first `uv run` in a fresh clone installs
  dependencies and can take longer than 10 seconds, so the snippet above raises the startup
  timeout. you can also run `uv sync` once before starting codex.
- changes to `AGENTS.md` load only when codex starts again.
- project `.codex/config.toml` is ignored until the project is trusted.
- to set or forward environment variables (for example `MOQ1_ROOT` with `uvx`), use the `env`
  table or the `env_vars` list in the server's config, or `--env KEY=value` on `codex mcp add`.

## sources

- https://github.com/openai/codex
- https://learn.chatgpt.com/docs/agent-configuration/agents-md (redirect target of
  https://developers.openai.com/codex/guides/agents-md)
- https://learn.chatgpt.com/docs/extend/mcp?surface=cli (redirect target of
  https://developers.openai.com/codex/mcp)
- https://learn.chatgpt.com/docs/config-file/config-advanced
