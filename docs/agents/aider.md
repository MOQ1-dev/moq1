# aider

an open-source (Apache-2.0) AI pair programmer in the terminal that edits files in your git
repository.
docs: https://aider.chat/docs/ · repo: https://github.com/Aider-AI/aider

last checked: 2026-12-08

## how it finds AGENTS.md

it does not read `AGENTS.md` by itself. load it as a read-only file:

```sh
aider --read AGENTS.md
```

or type `/read-only AGENTS.md` in the chat, or add a `read:` key to `.aider.conf.yml` (aider
looks in your home directory, the git root and the current directory; use the home one so you
do not change the MOQ1 checkout):

```yaml
read: [AGENTS.md, devices/band/band-qc-01/protocol.txt]
```

start aider from the root of the checkout. not verified: whether relative `read:` paths in the
home-directory file resolve against the current directory; use absolute paths if in doubt.

## use the CLI (no MCP)

aider's docs, options list and release history (up to v0.86.1) say nothing about MCP, and there
is no `--mcp` option. treat it as having no MCP support. third-party projects that wrap aider as
an MCP server do the opposite job and do not help here.

the route is the `moq1` command line with `--json` (contract in [../cli.md](../cli.md)). aider
can run shell commands with `/run` (alias `!`) and add the output to the chat:

```text
/run uv run moq1 device send battery --sim --json
/run uv run moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43 --json
```

useful commands: `uv run moq1 twin band-qc-01` (run it in a second terminal; it keeps running),
`uv run moq1 device send <command> --sim --json`, `uv run moq1 decode <hex> --json`,
`uv run moq1 validate --json`. `device send --sim` talks to an in-process twin, so the twin
does not need to be running for it.

## onboarding prompt

start the twin in another terminal first (`uv run moq1 twin band-qc-01`), then:

```sh
aider --read AGENTS.md --read devices/band/band-qc-01/protocol.txt
```

```text
/ask Follow AGENTS.md. You have no MCP tools: to test, ask me to /run `uv run moq1 ... --json`
commands and read their JSON. List the band's commands from protocol.txt with their confidence,
say which fields are below `verified`, and suggest the first `device send --sim --json` command
to try. Answer in the language I write in.
```

## running with a local model

ollama:

```sh
export OLLAMA_API_BASE=http://127.0.0.1:11434
aider --model ollama_chat/<model>
```

aider sets ollama's context window large enough for each request plus 8k tokens for the reply
(ollama's own default is 2k and it drops overflow silently). to fix a size, set `num_ctx` in
`.aider.model.settings.yml`.

any openai-compatible server (lm studio and others):

```sh
export OPENAI_API_BASE=<endpoint>
export OPENAI_API_KEY=<key>
aider --model openai/<model-name>
```

## known quirks

- aider commits its edits to git by default. use `--no-auto-commits` if you want to review first.
- `-m "<message>"` sends one message and exits; `--yes-always` answers yes to every prompt.
- `/run` adds the output to the chat optionally; `/test` adds it only when the command fails.
- the conventions page says `/read FILE`; the commands page lists `/read-only` and no `/read`.
  use `/read-only`.
- with no MCP, aider cannot call the twin-only tools (`inject_fault`, `set_value`,
  `play_recording`) or `get_packet_log`. pick an agent with MCP support for that.

## sources

- https://github.com/Aider-AI/aider
- https://aider.chat/docs/usage/conventions.html
- https://aider.chat/docs/config/aider_conf.html
- https://aider.chat/docs/usage/commands.html
- https://aider.chat/docs/config/options.html
- https://aider.chat/HISTORY.html
- https://aider.chat/docs/llms/ollama.html
- https://aider.chat/docs/llms/openai-compat.html
