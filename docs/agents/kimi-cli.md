# kimi code cli

moonshot AI's coding agent for the terminal (command `kimi`), open source under the MIT
license. official links: [repository](https://github.com/MoonshotAI/kimi-code),
[documentation](https://moonshotai.github.io/kimi-code/en/).

last checked: 2026-12-09

**status note.** the older kimi cli ([MoonshotAI/kimi-cli](https://github.com/MoonshotAI/kimi-cli))
was archived on 2026-09-23 and is no longer maintained; its page says existing installs will
stop working and points to kimi code cli (re-checked on 2026-12-09). this page covers kimi code cli. guides written for the old CLI (for
example `kimi mcp add` and `--mcp-config-file`) may not apply.

## how it finds AGENTS.md

kimi code cli uses `AGENTS.md` natively:

- `/init` analyses the codebase and generates an `AGENTS.md`.
- `/reload` tells the agent about outside changes to `AGENTS.md` files, and the CLI watches
  `AGENTS.md` for changes.

MOQ1 already has an `AGENTS.md`, so do not run `/init` in the clone; it would write over ours.

not verified: the exact discovery rules (global file location, parent and subdirectory
lookup, size limit). the official docs we could read do not spell them out. kimi help pages
that search engines show mention `~/.kimi/AGENTS.md` for a global file and loading from
subdirectories, but we could not load those pages to check.

## add the MOQ1 MCP server

kimi code cli reads MCP servers from a JSON file:

- user level: `~/.kimi-code/mcp.json` (or `$KIMI_CODE_HOME/mcp.json`), for all projects;
- project level: `.kimi-code/mcp.json` at the repository root, for that repository only.

```json
{
  "mcpServers": {
    "moq1-band": {
      "command": "uv",
      "args": ["run", "--directory", "/absolute/path/to/moq1", "moq1", "mcp", "band-qc-01", "--target", "twin"]
    }
  }
}
```

each entry also accepts `env` and `cwd`. you can instead run `/mcp-config` inside the CLI to
add the server interactively, and `/mcp` to check its connection status. for the real band
and the `uvx` variant, see [mcp.md](mcp.md).

a project-level `.kimi-code/mcp.json` takes effect only in a trusted workspace. in an
interactive session you choose `Trust and continue`. in headless runs (`kimi -p`) project
servers stay off in an untrusted workspace unless `KIMI_CODE_TRUST_WORKSPACE=1` is set.

## onboarding prompt

paste this as your first prompt:

```text
Read AGENTS.md in this repository and follow its rules. Then use the moq1-band MCP server:
call get_state (the server starts its own twin if none is running; the panel is at
http://localhost:4242), then list_commands, and give me a short table of the commands with
their confidence. Do not invent protocol bytes. Answer in my language.
```

## running with a local model

not verified. providers are set in `~/.kimi-code/config.toml` under `[providers.<name>]`. the
`openai` type covers openai and services compatible with its chat completions API, with
`base_url` overridable, and a provider needs an `api_key` or `api_key_env` or startup fails.
the docs give no example for a local server (ollama, vllm, lm studio), so pointing `base_url`
at one is untested by us.

## known quirks

- the CLI reads provider credentials only from its config file, not from shell environment
  variables.
- MCP servers are declared in `mcp.json`, not in `config.toml`.
- `-w` means `--worktree` (start in a new git worktree), not "working directory".

## sources

- https://github.com/MoonshotAI/kimi-code
- https://raw.githubusercontent.com/MoonshotAI/kimi-code/HEAD/README.md
- https://github.com/MoonshotAI/kimi-cli
- https://moonshotai.github.io/kimi-code/en/
- https://moonshotai.github.io/kimi-code/en/customization/mcp.html
- https://moonshotai.github.io/kimi-code/en/configuration/config-files
- https://moonshotai.github.io/kimi-code/en/configuration/providers.html
- https://moonshotai.github.io/kimi-code/en/reference/kimi-command.html
- https://moonshotai.github.io/kimi-code/en/reference/slash-commands.html
