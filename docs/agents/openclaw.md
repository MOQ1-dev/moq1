# openclaw

an open-source (MIT), self-hosted gateway that links chat apps to AI agents with tools,
sessions and memory. it is a personal assistant first, not a coding agent tied to one repository.
docs: https://docs.openclaw.ai/ · repo: https://github.com/openclaw/openclaw

last checked: 2026-12-09

## how it finds AGENTS.md

not from your MOQ1 checkout. openclaw injects the `AGENTS.md` of its own **agent workspace**
(default `~/.openclaw/workspace`) at the start of every session, together with `SOUL.md`,
`IDENTITY.md`, `USER.md` and others. that file is the agent's own instructions, not MOQ1's.

not verified: whether openclaw also reads `AGENTS.md` from a project directory it works in. the
docs do not say. so point it there yourself: give the absolute path in your first prompt (see
below). the workspace is only the default directory for file tools; absolute paths reach the
rest of the machine unless sandboxing is on.

do not set the workspace (`agents.defaults.workspace`) to the MOQ1 checkout: openclaw keeps
its persona and memory files there.

## add the MOQ1 MCP server

servers live under `mcp.servers` in openclaw's config, `~/.openclaw/openclaw.json`. save the
MOQ1 server with one JSON object:

```sh
openclaw mcp set moq1-band '{"command":"uv","args":["run","--directory","/absolute/path/to/moq1","moq1","mcp","band-qc-01","--target","twin"]}'
openclaw mcp status --verbose
openclaw mcp probe moq1-band
```

`status` shows what is saved without starting the server; `probe` opens a live connection and
lists the nine tools, but only while the gateway is stopped (see known quirks).

the same entry written by hand in `~/.openclaw/openclaw.json` (JSON5):

```json5
{
  mcp: {
    servers: {
      "moq1-band": {
        command: "uv",
        args: ["run", "--directory", "/absolute/path/to/moq1", "moq1", "mcp", "band-qc-01", "--target", "twin"],
      },
    },
  },
}
```

`openclaw mcp add <name> --command uv --arg ...` also exists (one `--arg` per argument). we use
`set` because our arguments start with `--` and the docs do not show how `--arg --directory`
is parsed.

## onboarding prompt

```text
My MOQ1 checkout is at /absolute/path/to/moq1. Read /absolute/path/to/moq1/AGENTS.md and
follow it for this task. Start the twin with
`uv run --directory /absolute/path/to/moq1 moq1 twin band-qc-01` in the background (panel at
http://localhost:4242). Then use the moq1-band MCP tools: call get_state, then list_commands,
and give me a short list of the commands with their confidence. Say which fields are below
`verified`. Answer in the language I write in.
```

## running with a local model

openclaw talks to ollama's native API. run `openclaw onboard`, choose **ollama**, then
**local only**. for a local server any placeholder key works:
`export OLLAMA_API_KEY="ollama-local"`. pick the model with `openclaw models set ollama/<model>`
(or `agents.defaults.model.primary` in the config) and check with
`openclaw models list --provider ollama`.

use `http://host:11434` as the base URL, **not** the `/v1` openai-compatible URL: the docs say
`/v1` breaks tool calling, and the model then prints tool calls as plain text. the config key is
spelled `baseUrl`; `baseURL` is rejected.

## known quirks

- MCP tools go through openclaw's tool-profile and tool-policy controls like any other tool.
  `toolFilter.include` / `toolFilter.exclude` limit what a server exposes. on our test mac
  (2026-12-09) a new server's tools were allowed with no extra policy change; check yours.
- the first tool listing has a 10 s deadline unless the server sets a request timeout
  (`requestTimeoutMs`). the first `uv run` may build the environment; run `uv sync` in the
  checkout once beforehand.
- approval for MCP tools in codex-backed sessions follows the session's permission mode;
  `openclaw mcp configure <server> --approval approve|prompt|auto` overrides it per server.
- ACP bridge sessions do not accept per-session MCP servers.
- `openclaw mcp set` is hot-reloaded by a running gateway (verified 2026-12-09).
- `openclaw mcp probe` refuses to run while the gateway is running (it needs offline state
  ownership); use `openclaw mcp status --verbose` or a first session instead.
- checked on our test mac with openclaw 2026.12.3 on 2026-12-09: `mcp set`, `mcp status`,
  `agent --message-file`.
- check `openclaw mcp --help` on your version before relying on a flag.

## trial run against the twin

status: **run on 2026-12-09, pass.** openclaw 2026.12.3, gateway running as a macos launchagent,
default model route (a hosted frontier model through openclaw's CLI backend), twin
`band-qc-01` already running on port 4242. the prompt was the one from
[prompts/build-your-own-app.md](../../prompts/build-your-own-app.md) with the absolute checkout
path in its first line and a concrete goal: a one-page live heart-rate and battery display. it
was sent with `openclaw agent --session-key agent:main:moq1-trial --message-file <prompt>`, the
same agent turn a chat channel would start.

what happened:

- **AGENTS.md:** read from the absolute path given in the prompt, first thing. nothing from the
  repo was injected automatically.
- **MCP server:** `openclaw mcp set` was hot-reloaded by the running gateway (log line
  `config hot reload applied (mcp.servers)`); no restart needed.
- **approval:** none. every tool call, MCP and shell alike, ran without asking, under that
  machine's existing approval policy. check yours before you give it a checkout:
  `openclaw approvals --help`.
- **twin:** `get_state` reported `mode: attached` to the running twin. the agent called
  `send_command` (battery, realtime_start), `inject_fault` (disconnect twice, low_battery on and
  off) and `get_packet_log`, and left the twin as it found it.
- **the app:** typescript page on the generated SDK, no hex literals or UUIDs in its source,
  typecheck and its twin test green. it found and fixed its own reconnect race (a request sent
  before the link was back up). checked afterwards in a browser: moving the twin panel's heart
  rate slider to 140 showed 140 on the page within a second.
- **honesty:** it named every field below `verified`, the open conflicts it touched (C01-C04)
  and two things the spec does not say (keep-alive timeout, low-battery threshold), and labelled
  its own 20 % threshold as its own choice. nothing invented.
- **quirk:** on a fresh openclaw workspace the agent ends its first reply by asking what you want
  to call it (its own onboarding persona). harmless; answer or ignore.
- **not run:** a local model through ollama. the result above says nothing about small local
  models and tool calling.

to replay it (about 10 minutes):

1. `uv sync` in the checkout, then `uv run moq1 twin band-qc-01` in one terminal.
2. add the server with the `openclaw mcp set moq1-band ...` line above and check it with
   `openclaw mcp status --verbose`. `openclaw mcp probe` only works with the gateway stopped
   ("requires exclusive offline state ownership"); with the gateway running, the first session
   is the real check.
3. start a session (chat app, `openclaw tui`, or `openclaw agent --message-file ...`) and send the
   prompt from `prompts/build-your-own-app.md`, with the absolute path to the checkout in its
   first line.
4. watch for: whether it reads `AGENTS.md` from the path; whether tools need approval; whether
   `get_state` says `mode: attached`; whether the app follows the panel's sliders; anything it
   invents.

## sources

- https://docs.openclaw.ai/
- https://github.com/openclaw/openclaw
- https://docs.openclaw.ai/concepts/agent-workspace.md
- https://docs.openclaw.ai/tools/mcp.md
- https://docs.openclaw.ai/cli/mcp.md
- https://docs.openclaw.ai/cli/mcp/registry
- https://docs.openclaw.ai/providers/ollama.md
- https://docs.openclaw.ai/providers/ollama/setup
