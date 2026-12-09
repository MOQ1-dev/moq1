# gemini cli

google's coding agent for the terminal (command `gemini`), open source under Apache-2.0.
official links: [repository](https://github.com/google-gemini/gemini-cli),
[documentation](https://geminicli.com/docs/).

last checked: 2026-12-09

**status note.** the repository README says free individual access and google AI pro/ultra
moved to antigravity cli (`agy`) on june 18, 2026, and that gemini cli is maintained for
enterprise gemini code assist on google cloud; the docs site carries a matching banner.
re-checked on 2026-12-09 against both. this page covers gemini cli only. not verified: how antigravity cli finds `AGENTS.md` or configures MCP servers.

## how it finds AGENTS.md

not by default. gemini cli reads context files named `GEMINI.md`: a global one in
`~/.gemini/GEMINI.md`, plus those in your workspace directories and their parent directories,
and those in a directory (and its parents) when a tool touches a path there.

to make it read `AGENTS.md`, set `context.fileName` in a `settings.json`. it takes a string or
a list:

```json
{
  "context": {
    "fileName": ["AGENTS.md", "GEMINI.md"]
  }
}
```

put it in `~/.gemini/settings.json` (all your projects) or in `.gemini/settings.json` at the
root of your MOQ1 clone (this project only). inside gemini cli, `/memory show` prints the
loaded context and `/memory reload` re-reads it.

## add the MOQ1 MCP server

in the same `settings.json` (user `~/.gemini/settings.json` or project
`.gemini/settings.json`), next to `context`:

```json
{
  "context": {
    "fileName": ["AGENTS.md", "GEMINI.md"]
  },
  "mcpServers": {
    "moq1-band": {
      "command": "uv",
      "args": ["run", "--directory", "/absolute/path/to/moq1", "moq1", "mcp", "band-qc-01", "--target", "twin"]
    }
  }
}
```

there is also a CLI form, `gemini mcp add [options] <name> <commandOrUrl> [args...]`, with
`-s user|project` (default `project`), `-t stdio|sse|http` (default `stdio`) and `-e KEY=value`.
not verified: whether `gemini mcp add` passes our server's own flags (`--directory`,
`--target`) through untouched, because the docs show no `--` separator. use the
`settings.json` block above to be safe.

type `/mcp` inside gemini cli to see servers, their status and their tools. for the real band
and the `uvx` variant, see [mcp.md](mcp.md).

## onboarding prompt

paste this as your first prompt:

```text
Read AGENTS.md in this repository and follow its rules. Then use the moq1-band MCP server:
call get_state (the server starts its own twin if none is running; the panel is at
http://localhost:4242), then list_commands, and give me a short table of the commands with
their confidence. Do not invent protocol bytes. Answer in my language.
```

## running with a local model

not supported as a general feature. the settings reference lists only narrow options:
`GOOGLE_GEMINI_BASE_URL` overrides the gemini API base URL (it must speak the gemini API), and
an experimental gemma model router needs a local endpoint that serves gemma through the gemini
API. not verified: any setup that runs MOQ1 work on a local model.

## known quirks

- every MCP tool gets a full name of the form `mcp_{serverName}_{toolName}`, for example
  `mcp_moq1-band_get_state`. do not use underscores in the server name; `moq1-band` is fine.
- gemini cli removes sensitive variables from the environment it passes to MCP servers by
  default. variables you set in the server's `env` block are passed. if you use the `uvx`
  variant, set `MOQ1_ROOT` in `env` (see [mcp.md](mcp.md)).
- MCP servers in a folder you have not trusted are only tested and shown as connected once
  the folder is trusted.
- MCP connection errors for background servers are silent by default. check `/mcp` if the
  tools do not show up.
- `trust: true` on a server skips every tool confirmation. leave it off for `--target real`.
- the default MCP request timeout is 600,000 ms (10 minutes); set `timeout` to change it.

## sources

- https://github.com/google-gemini/gemini-cli
- https://geminicli.com/docs/
- https://geminicli.com/docs/reference/configuration
- https://geminicli.com/docs/cli/gemini-md
- https://geminicli.com/docs/tools/mcp-server
