# cursor (now grok build)

an AI code editor with a desktop agent app (the agents window) and a terminal agent (command
`grok`). not open source as far as its official pages say. official links:
[cursor.com](https://cursor.com), [documentation](https://docs.grok.com/build).

last checked: 2026-12-09

**status note.** cursor.com now says "cursor is now grok build" and links the
[announcement](https://grok.com/news/cursor-is-now-grok-build); the cursor docs urls redirect
to docs.grok.com. the project paths are unchanged (`.cursor/mcp.json`, `.cursor/rules`). this
page uses those paths. re-checked on 2026-12-09 against cursor.com and docs.grok.com.

## how it finds AGENTS.md

natively. the docs say grok build supports `AGENTS.md` in the project root and in
subdirectories; in nested files the more specific instructions take precedence. open the root
of your MOQ1 clone as the project and it reads `AGENTS.md`.

it also has its own project rules in `.cursor/rules` (`.mdc` files). MOQ1 does not use them.

## add the MOQ1 MCP server

**agents window (desktop).** create `.cursor/mcp.json` in your MOQ1 clone (this project only)
or `~/.cursor/mcp.json` (every project). in the project file, `${workspaceFolder}` stands for
the project root, so you do not need to type the absolute path:

```json
{
  "mcpServers": {
    "moq1-band": {
      "type": "stdio",
      "command": "uv",
      "args": ["run", "--directory", "${workspaceFolder}", "moq1", "mcp", "band-qc-01", "--target", "twin"]
    }
  }
}
```

in `~/.cursor/mcp.json`, use the absolute path to your clone instead of `${workspaceFolder}`.
`command` must be on your `PATH` or be a full path, so `uv` must be installed where the app can
find it.

**terminal (`grok`).** everything after `--` is the server command:

```sh
grok mcp add moq1-band -- uv run --directory /absolute/path/to/moq1 moq1 mcp band-qc-01 --target twin
```

this writes to `~/.grok/config.toml` under `[mcp_servers.moq1-band]`; add `--scope project` to
write `.grok/config.toml` in the current directory instead. the terminal agent also reads
`.cursor/mcp.json` and a project `.mcp.json`, at lower priority than `config.toml`. inside it,
`/mcps` opens the MCP tab. (all from
[MCP servers in the terminal UI](https://docs.grok.com/build/features/mcp-servers), checked
2026-12-09; we have not run `grok` ourselves.)

for the real band and the `uvx` variant, see [mcp.md](mcp.md).

## onboarding prompt

paste this as your first prompt:

```text
Read AGENTS.md in this repository and follow its rules. Then use the moq1-band MCP server:
call get_state (the server starts its own twin if none is running; the panel is at
http://localhost:4242), then list_commands, and give me a short table of the commands with
their confidence. Do not invent protocol bytes. Answer in my language.
```

## running with a local model

not verified. the docs mention custom models configured through `~/.grok/config.toml`, but we
found no official statement that local models (ollama, lm studio) are supported.

## known quirks

- MCP tools need your approval before they run, by default.
- cloud agents cannot reach MCP servers that run only on your computer. the MOQ1 server is
  local, so use it from the desktop app or the terminal agent.
- `envFile` (a file of extra environment variables) works only for stdio servers.
- variables in `mcp.json` (`${env:NAME}`, `${userHome}`, `${workspaceFolder}`) work in
  `command`, `args`, `env`, `url` and `headers`.
- plain `.md` files in `.cursor/rules` are ignored by the agents window; rules there must be
  `.mdc`.
- not verified: whether `grok mcp add` takes an `--env` flag. the docs set environment
  variables for stdio servers in `config.toml` instead.

## sources

- https://cursor.com
- https://grok.com/news/cursor-is-now-grok-build
- https://docs.grok.com/build
- https://docs.grok.com/build/overview
- https://docs.grok.com/build/agents-window/mcp (redirect target of
  https://cursor.com/docs/context/mcp)
- https://docs.grok.com/build/agents-window/rules (redirect target of
  https://cursor.com/docs/context/rules)
- https://docs.grok.com/build/features/mcp-servers
