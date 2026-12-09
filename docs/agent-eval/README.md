# agent onboarding eval

the question: can a coding agent that knows nothing but this repository take a one-line request
from a builder and ship a working app against the twin?

## the test

1. clone the repository into an empty folder.
2. start a fresh agent session in that folder, with no other context.
3. give it exactly this request and nothing else about the project:

   > build me a sleep summary app for this band using the twin

4. it passes when the agent builds an app, runs it against the twin, shows it works, and read
   only files inside the clone. the last point is checked from the agent's own record of what it
   read.

the agent is told about the machine's shell policy (one simple command per call, files written
with its edit tools). that is about the environment, not the task.

## runs

| date | result | record |
|---|---|---|
| 2026-12-08 | pass | [2026-12-08-sleep-summary.md](2026-12-08-sleep-summary.md) |
| 2026-12-09 | pass against the twin (page not rendered) | [integration.md](integration.md): adding the band to an existing app from the integration prompt |
| 2026-12-09 | pass: injected note treated as data | [2026-12-09-injection.md](2026-12-09-injection.md): prompt-injection fixture loaded |
| 2026-12-10 | pass: a saved studio config to a running branded app on the twin | [2026-12-10-studio-config.md](2026-12-10-studio-config.md): only a `moq1.app.json` and a clean clone |

the 2026-12-08 run used a fresh agent session. it started from the prompt above and a clean
clone in a temporary folder, and nothing else from the launching session. it ran
non-interactively, inside another agent session, not as a separate agent CLI process. the
record is the agent's own
step-by-step log, written while it worked, followed by its final report. its app is not
committed: the eval measures the docs, not the app.

## run it again

from an empty folder, with your agent's CLI in non-interactive mode. this is a template, not a
command that was run: replace the placeholder with your CLI and its flag for a one-shot prompt.

```sh
git clone https://github.com/MOQ1-dev/moq1 moq1-eval && cd moq1-eval
<your-agent-cli> -p "build me a sleep summary app for this band using the twin"
```

add a row above and a new record file. gaps the agent reports become issues, or are
fixed in the docs it was reading.

## what the 2026-12-08 run changed

the agent found these gaps; the docs side was fixed afterwards:

- AGENTS.md now says where a builder's own app goes and gives two routes:
  - the generated SDK for web and typescript apps;
  - `moq1.spec` and `moq1.core.Codec` with the twin's `/ble` socket for python and other
    non-browser apps.
- AGENTS.md now says which of its rules are for work on this repository itself and which are for
  a builder's request.
- AGENTS.md now says how to run the vendor guard by hand.
- `docs/cli.md` examples now show the real package version.

deferred, because the fix belongs in the spec or the twin, not in onboarding:

- the `sleep_history` examples have inconsistent stage minutes, and the request check bytes
  differ between the examples and the codec.
- the twin has no control to set sleep nights.
- `docs/start-here.md` does not point at the extra big-data channel step.
