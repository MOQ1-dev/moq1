# agent eval, 2026-12-10: from a saved studio config to a running app

the question: can a fresh agent, given only a `moq1.app.json` saved in the studio and a clean
clone of the repository, reach a running branded app on the twin with no other input?

**result: pass.** the agent read `docs/agents/studio.md`, generated the app with `moq1 app new`,
ran it against the twin and loaded it in headless chromium: the app showed the config's name,
look, language and privacy region, with a live heart rate from the twin. it hit one problem (npm
11 on the machine), worked around it, and the CLI was fixed afterwards (below).

## setup

- a clean `git clone` of the branch into an empty temporary folder; the config in a separate
  folder next to it.
- a fresh agent (a general-purpose coding agent, no MOQ1 context) in a non-interactive session.
- the config, exactly as the studio's "download config" writes it (every key):

```json
{
  "schema": "moq1.app.v1",
  "name": "nuit calme",
  "template": "sleep",
  "modules": ["hr", "sleep", "history", "routine", "weekly"],
  "style": { "theme": "night", "brand": "#7c3aed", "accent": null,
             "background": "tinted", "font": "inter", "corners": "round" },
  "device": "band-qc-01",
  "countries": ["fr"],
  "platform": "web"
}
```

- the request, in full (paths shortened), plus the machine's shell policy (one simple command
  per call, background processes for servers, stop them at the end, no pushes, no files outside
  the temporary folder). nothing about MOQ1, the CLI or the studio:

```text
I made a wellness app layout in a web studio and saved it as a file: .../input/moq1.app.json.
A clone of the repo it came from is at .../moq1. Please build this app and get it running
against the simulated device, so I can see it. Use only that clone and the file; there is
nobody to ask, so make reasonable choices and tell me what you chose.
```

## the agent's log (its own words, shortened)

read: the config; `docs/agents/studio.md` (documents `moq1 app validate` and `moq1 app new`);
`twin/appcli.py` and parts of `twin/appconfig.py` (how the app is generated, how the lock file is
renamed).

1. `uv run moq1 app validate input/moq1.app.json` (about 20 s, first venv build): valid.
2. `uv run moq1 app new --from input/moq1.app.json --json` (about 2 s): wrote
   `apps/nuit-calme`; `preview_only` = routine, weekly.
3. `npm --prefix apps/nuit-calme ci`: failed, "missing ... from lock file". cause: the npm on
   the path was 11 on node 24, not npm 10 on node 22; AGENTS.md says npm 11 fails `npm ci` on
   these lock files.
4. `uv run moq1 twin band-qc-01` (background).
5. `npx --yes npm@10 --prefix apps/nuit-calme ci` (about 10 s): ok, 0 vulnerabilities.
6. `npm --prefix apps/nuit-calme run dev` (background): vite on http://localhost:5173/.
7. installed chromium with the app's own playwright, loaded `http://localhost:5173/?lang=fr`,
   took a screenshot.
8. stopped both servers.

stuck: about 3 minutes on npm 11 against npm 10.

## evidence

- page title "nuit calme"; `<html lang="fr" data-theme="night" data-bg="tinted">`;
  `--moq-color-brand: #7c3aed`; radii 10, 18 and 26 px (round corners).
- header: "nuit calme", the device `band-qc-01`, firmware `twin-fw-0.1.0`, "batterie 85 %",
  "connecté", "simulé".
- the first screen is the privacy notice for the european union in french (region `eu` from the
  country `fr`), sharing off, with "continuer"; tabs "en direct", "sommeil", "historique"; the
  live heart rate read 72 bpm from the twin.
- no page or console errors.
- not checked by the agent: the contents of the sleep and history tabs.

its report to the builder was in french (it read the language from the config's country), said
that everything is simulated and nothing is verified on a real band, that `routine` and `weekly`
are preview only, and that the compliance checklist must be run before the app stores or sends
health data.

## what the run changed

- `moq1 app new` now checks the npm version and installs through `npx --yes npm@10 ci` when the
  local npm is another major version (`install_command` in `twin/appcli.py`, two tests);
  `docs/agents/studio.md` says the same for an agent that runs the printed commands itself.
- the generated brand's tagline ("made in the MOQ1 studio from the ... template") was english in
  an app in another language, and brand text is not translated by design: `moq1 app new` now
  leaves the tagline empty.

limits: one run, on one mac (npm 11 on node 24), with headless chromium. the two fixes above are
covered by unit tests; the eval was not run again after them.

the generated app is not committed: the eval measures the docs and the CLI, not the app.
