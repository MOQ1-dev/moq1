# start here

no hardware background needed. if you can follow a recipe, you can do this.

## what is a band?

a band is a small gadget you wear on your wrist. this one has no screen. inside are sensors that
notice your heartbeat, your movement and how well you slept, and a tiny battery. it does not show
you anything itself. it sends what it measures to an app on a phone or a computer, and the app
shows it.

## how do they talk? bluetooth LE

bluetooth LE (low energy) is the quiet cousin of the bluetooth in your headphones. it sends very
small messages over short distances and barely uses any battery. the band and the app talk by
swapping short packets of bytes: the app sends a request ("what is your battery level?") and the
band sends back an answer. the exact shape of every message is the protocol. in this repository
the protocol is written down in `devices/band/band-qc-01/protocol.md`, so nobody has to guess.

## what is a twin?

a twin is a pretend band that runs on your computer. it speaks exactly the same protocol as the
real one, so an app cannot tell the difference. you can build and test your whole app against
the twin tonight, for free, with no hardware, and change its heart rate or battery with a click.
when the app works, the same code can talk to a real band.

## run it in 3 commands

you need [uv](https://docs.astral.sh/uv/) installed (it runs python programs for you).

```sh
git clone https://github.com/MOQ1-dev/moq1 && cd moq1
uvx --from . moq1 twin band-qc-01
uvx --from . moq1 decode 03 40 00 00 00 00 00 00 00 00 00 00 00 00 00 43
```

the second command starts the twin and opens a panel at http://localhost:4242. leave it running
and open a second terminal for the third command, which translates one packet into words.

## ask your agent to build an app

your agent is the AI assistant you already use for coding. open this folder with it and say what
you want, in your own language. for example:

> read AGENTS.md. build a small app that shows my heart rate live from the band twin.

your agent reads the protocol, starts the twin and tests against it. it can even drive the twin
directly through the MCP server, described in [agents/mcp.md](agents/mcp.md). an MCP server is a
small program that gives an AI assistant a set of buttons it can press, here to read the band's
state and send it commands.

one honest note: nothing in the protocol has been proven on a real band yet. the docs say how
sure we are about every field, and a good agent will tell you.

## where to go next

- [README.md](../README.md): the short overview of the project.
- [AGENTS.md](../AGENTS.md): the rules and map your agent follows.
- [cli.md](cli.md): every `moq1` command.
- [white-label/fork-and-build.md](white-label/fork-and-build.md): turn it into your own branded app.
- [ORDERING.md](../ORDERING.md): how to get a real unit when your app works.
