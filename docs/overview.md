# overview

the longer text that used to live in the [README](../README.md). the README is the short front door; this page holds the rest.

you want to build your own smart band. the factory wants 1,000 units, a wechat call and an NDA before it sends you a PDF in chinese. the ios SDK is a closed binary that won't even build for the simulator.

new here? start with the [manual](https://github.com/MOQ1-dev/manual). it explains the whole path, from first idea to a real unit, in plain language. this repository is the code and the specs behind it.

## try it with zero install

open the [playground](https://moq1.dev/playground/): the twin runs in your browser and the app sits next to it. nothing to install, nothing leaves your machine.

## quickstart notes

the twin opens a panel at http://localhost:4242 and runs until Ctrl-C; run the decode in a second
terminal. you need [uv](https://docs.astral.sh/uv/); `pipx install .` works as an alternative.
new to all this? read [docs/start-here.md](start-here.md).

## how it works

1. **spec.** one file per device, `device.yaml`, is the single source of truth: every command,
   packet layout and field, each with a confidence level and a source. the protocol docs are
   generated from it.
2. **twin.** a simulator that speaks the exact same protocol, so you build against it tonight.
3. **real unit.** when the app works against the twin, you order one real unit. the same code
   talks to it over bluetooth.

## devices

the list of devices is in the [README](../README.md). glasses are coming. details for every device are in [CATALOG.md](../CATALOG.md).

## white-label

one app for all devices: [apps/whitelabel-web/](../apps/whitelabel-web/) detects the device and
switches its features on or off. fork it, rebrand it, ship it:
[docs/white-label/fork-and-build.md](white-label/fork-and-build.md).

already have an app or a platform? add the band to it, with your own agent:
[docs/integrate/README.md](integrate/README.md).

## for agents

point your agent at [AGENTS.md](../AGENTS.md) first. the command line is described in
[docs/cli.md](cli.md) (every command takes `--json`), and the MCP server setup is in
[docs/agents/mcp.md](agents/mcp.md). setup notes for your agent are in
[docs/agents/README.md](agents/README.md). ready-to-paste prompts for the common jobs (build an
app, rebrand, add a device, verify a real unit and more) are in [prompts/](../prompts/README.md).

## ordering

one unit, then a pilot, then production. see [ORDERING.md](../ORDERING.md).

## community

discord: opening soon.

## contribute

one branch and one pull request per change, with CI green before it is merged. spec corrections
with a source are the most useful contribution. read [AGENTS.md](../AGENTS.md) for the rules. report
a vulnerability privately: [SECURITY.md](../SECURITY.md).

developer setup: python 3.11+ with [uv](https://docs.astral.sh/uv/) for the twin and the CLI;
node 22 with npm 10 for the typescript projects (npm 11 fails `npm ci --prefix <dir>` on our lock
files). the commands are in [AGENTS.md](../AGENTS.md), "developer setup".

[docs/official-sources.md](official-sources.md) lists the only places MOQ1 publishes; how to
check a release download is in [docs/verify-releases.md](verify-releases.md).

## license

the license files: code is [Apache-2.0](../LICENSE), with a [NOTICE](../NOTICE). the
[manual](https://github.com/MOQ1-dev/manual) and our docs are [CC BY 4.0](LICENSE). vendor
material is not ours and is not in this repository. the name MOQ1 and the MOQ1 mark are not under
these open licences: a fork may use the code and the docs, but not the mark, and may not present
itself as MOQ1 (see [brand/README.md](../brand/README.md)). the disclaimer and the privacy text are in the
manual: [disclaimer](https://github.com/MOQ1-dev/manual/blob/main/7%20-%20Disclaimer.md) ·
[privacy](https://github.com/MOQ1-dev/manual/blob/main/8%20-%20Privacy.md).
