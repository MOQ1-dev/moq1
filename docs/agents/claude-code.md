# claude code

anthropic's coding agent for the terminal, IDEs and desktop (command `claude`). not open
source: its repository's licence reads "all rights reserved" under anthropic's commercial
terms. official links: [repository](https://github.com/anthropics/claude-code),
[documentation](https://code.claude.com/docs).

last checked: 2026-12-08

## how it finds AGENTS.md

claude code reads `CLAUDE.md` files: `./CLAUDE.md` or `./.claude/CLAUDE.md` in your working
directory and the directories above it, plus your own `~/.claude/CLAUDE.md`.

in MOQ1, `CLAUDE.md` is a symlink to `AGENTS.md`, so claude code reads `AGENTS.md` through it.
nothing to set up. the docs list this symlink as a supported setup and say the content is read
once.

claude code v2.1.277 and later also read `AGENTS.md` directly when there is no `CLAUDE.md`,
`.claude/CLAUDE.md` or `CLAUDE.local.md` in the working directory or above it. in MOQ1 the
symlink makes that rule moot. run `/memory` to see which instruction files were loaded.

## add the MOQ1 MCP server

with the CLI. options such as `--transport`, `--scope` and `--env` go before `--`; everything
after `--` is the server command:

```sh
claude mcp add --transport stdio moq1-band -- uv run --directory /absolute/path/to/moq1 moq1 mcp band-qc-01 --target twin
```

the default scope is `local` (only you, this project). add `--scope user` for all your
projects, or `--scope project` to write a `.mcp.json` file at the project root that you can
share. MOQ1 does not ship a `.mcp.json`, because the path differs per clone.

a hand-written `.mcp.json` at the root of your clone looks like this:

```json
{
  "mcpServers": {
    "moq1-band": {
      "type": "stdio",
      "command": "uv",
      "args": ["run", "--directory", "/absolute/path/to/moq1", "moq1", "mcp", "band-qc-01", "--target", "twin"]
    }
  }
}
```

`.mcp.json` expands `${VAR}` and `${VAR:-default}` in `command`, `args` and `env`. claude code
asks for approval before it uses servers from a project `.mcp.json` in an interactive session.

check it with `claude mcp list`, or type `/mcp` inside claude code. for the real band and the
`uvx` variant, see [mcp.md](mcp.md).

## onboarding prompt

paste this as your first prompt:

```text
Read AGENTS.md in this repository and follow its rules. Then use the moq1-band MCP server:
call get_state (the server starts its own twin if none is running; the panel is at
http://localhost:4242), then list_commands, and give me a short table of the commands with
their confidence. Do not invent protocol bytes. Answer in my language.
```

## running with a local model

not supported. claude code can route through an LLM gateway with `ANTHROPIC_BASE_URL`, but
the docs say anthropic does not support routing claude code to non-claude models through any
gateway.

## known quirks

- because `CLAUDE.md` is a symlink, claude code's edit and write tools refuse to write through
  it and point to the target, `AGENTS.md`. edit `AGENTS.md`.
- on windows, git checks out a committed symlink as a plain text file unless `core.symlinks`
  is on. the clone then has a one-line `CLAUDE.md` instead of our instructions. the docs
  suggest a `CLAUDE.md` containing `@AGENTS.md` in that case.
- adding a `CLAUDE.local.md` does not change what MOQ1 loads (the symlinked `CLAUDE.md`
  already counts), but in other repos that rely on `AGENTS.md` alone it stops claude code from
  reading `AGENTS.md`.
- with `--env`, put another option (such as `--transport stdio`) between `--env` and the
  server name, or the CLI reads the name as another `KEY=value` pair.
- set the MCP server startup timeout with `MCP_TIMEOUT` in milliseconds, for example
  `MCP_TIMEOUT=10000 claude`. the first `uv run` in a fresh clone installs dependencies; run
  `uv sync` once first if the server is slow to start.
- in `claude -p` runs, project `.mcp.json` servers load without the approval prompt.

## sources

- https://github.com/anthropics/claude-code
- https://raw.githubusercontent.com/anthropics/claude-code/main/LICENSE.md
- https://code.claude.com/docs/en/memory
- https://code.claude.com/docs/en/mcp
- https://code.claude.com/docs/en/sub-agents
- https://code.claude.com/docs/en/llm-gateway
