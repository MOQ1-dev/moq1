# eval run: integrate the band into an existing app

the question: can a coding agent that has only the integration prompt, this repository and the
twin add the band to an app it did not write, with no change to its login, no change to or
migration of its existing records, and only additive data-model changes (one optional field and
one new function, which the prompt allows)?

## setup

- prompt: [docs/integrate/agent-prompt.md](../integrate/agent-prompt.md), with the blanks filled in
  (device `band-qc-01`, codebase: the folder it is in).
- the "existing app": [examples/existing-app-web/](../../examples/existing-app-web/README.md), a
  throwaway vite and typescript app with its own login (`src/auth.ts`) and its own data model
  (`src/model.ts`) and no MOQ1 code in it. the MOQ1 checkout sat next to it.
- agent: a fresh agent session that received only the prompt and the two folders. it started
  with no context from the session that launched it.
- headless limits: there was no MCP client, so the agent used the CLI equivalents (the twin's
  sockets and `moq1 device send --sim --json`). there was no browser, so the page was never
  rendered. it was not allowed to stop its own background processes.
- the agent's change was kept as one commit on a throwaway branch ("integration added by a fresh
  agent"). the eval measures the docs, not the app.

## step log

the agent kept this log while it worked. lightly cleaned. "doc issue" lines are the gaps it
reported.

1. read AGENTS.md. clear; rules noted.
   - doc issue: much of AGENTS.md at the time (its run rules, "decide, don't ask") was for
     contributors to this repository, so an integrator has to work out
     which rules apply. "decide, don't ask" conflicts with the prompt's "ask before altering
     auth or the data model".
   - the run was headless, so the agent could not ask before adding the optional field; it logged
     the choice instead.
2. read `docs/integrate/README.md`. the route table led to `web.md`. chose the web route.
3. read `web.md` and the app (README, `src/*`, `package.json`, `vite.config.ts`, `tsconfig.json`).
   the app has no test runner, so the agent added vitest. a `Workout` is typed in by hand (user,
   kind, day, minutes) and has no start or finish, so the agent added a separate "band workout" flow
   and an optional `band` field on `Workout`. no existing record or login code changed.
4. read `protocol.txt`, `sdk/README.md`, `twin/transports/README.md` and the pages for
   `realtime_start` and `realtime_keepalive`.
   - doc issue: the `web.md` example starts live heart rate but never sends `realtime_keepalive`
     (the spec says the app sends it periodically; the vendor demo every 20 s) and does not say
     whether the stream stops without it. the agent sends it every 20 s.
5. route: the typescript SDK in the browser through `"@moq1/sdk": "file:../../sdk/ts"`. new files
   under `src/band/` and `test/`, changes to `package.json`, `vite.config.ts`, `tsconfig.json`,
   `src/model.ts`, `src/main.ts` and the README.
6. `npm install` with the `file:` dependency and vitest: worked.
7. `vite.config.ts`: copied the proxy from `web.md` and added the SDK folder to `server.fs.allow`.
   - doc issue: the snippet does not typecheck in an app with `"types": ["vite/client"]` until
     `@types/node` is installed (`node:path`, `process`). not mentioned. installed it.
8. `npm run typecheck` passes. the SDK sources typecheck under the app's strict config with no
   changes.
9. wrote the band module. the SDK exports `Confidence` and `Decoded`. used
   `decode(..., {char: "uart.notify"})`; the battery answer decodes as command `battery` (fields
   `level`, `charging`), the push as `device_report` with kind `battery`.
   - doc issue: `web.md` says nothing about reading the battery, by request or by push, and the
     vendor note that commands go one at a time is only in the EDGE list of `protocol.txt`. the
     agent had to read the protocol file and the runtime code.
   - doc issue (minor): `sdk/README.md` says the best confidence you will see is `community`, but
     the `live_heart_rate` capability reports `vendor-doc` (with unknown fields). stale.
10. started the twin in the background (`moq1 twin band-qc-01 --json`): ready on
    `ws://127.0.0.1:4242/ble`.
11. `npm test` (unit tests, fake socket): 30 pass, 5 skipped. packets in tests are built with
    `codec.encodeResponse`, no hex by hand.
12. `npm run test:twin` against the live twin: 5 pass (live heart rate set to 118, a changed value,
    `not_worn` fault, `disconnect` fault with reconnect and resume, `low_battery` fault with battery
    at or below 20). it added npm scripts because setting the environment variable inline needed
    approval in that environment.
13. started the vite dev server in the background. the same 5 tests through the proxy failed at
    first with "control socket failed" when pointed at `ws://127.0.0.1:5180/twin`. cause: vite
    listened on `localhost`, which here was IPv6 only. with `ws://localhost:5180/twin` all 5 pass,
    so the proxy in `web.md` works.
    - doc issue (minor): `web.md` does not warn that vite's `localhost` may not be `127.0.0.1`.
14. `npm run build` (typecheck and vite build): ok, 25 modules, 100 kB of javascript (the SDK specs
    are bundled).
15. `moq1 device send battery --sim --json`: level 85, not charging.
    - doc issue: that command writes a capture file into the MOQ1 checkout's `captures/` by
      default. the docs do not say to pass `--capture-dir` when the checkout should stay clean.
      the agent deleted the file.
16. could not do: use the MCP server (no client); click through the page (no browser). the page
    code is typechecked and built but was never rendered. the logic behind it (the band module, the
    workout session, the model, the describe helper) is tested.
17. could not stop its background twin and vite server (the kill command needed approval). they end
    with the run.
18. doc issue: `web.md` calls its example "typechecked and run", but it covers neither reconnect,
    nor battery, nor an `error_code` other than `ok` beyond a comment. a reconnect loop was
    referred to the white-label app's source, which the task did not allow reading, so the agent
    designed its own (waits of 0.5, 1, 2 and 5 s).
19. doc issue (minor): nothing in `docs/integrate/` says how to add tests to an app with no test
    runner. the twin's control commands (set heart rate, faults), which a web integrator needs to
    test, are only in `twin/transports/README.md`.

## result (the agent's own summary)

- route: web, the typescript SDK through `file:../../sdk/ts`, plus a vite dev proxy `/twin`.
- `src/auth.ts` and existing workouts untouched. the only data-model change is additive: an
  optional `band?: BandData` field on `Workout`, a new `BandData` interface and a new
  `addBandWorkout` function in `src/model.ts`.
- 30 unit tests with a fake socket: normal flow, not worn, error codes, a bad checksum, stale
  readings, a dropped link with reconnect, a late packet from a dead socket, low battery, no
  battery answer, and the average.
- `npm run test:twin`: 5 pass against a live twin (live heart rate, a changed value, `not_worn`,
  disconnect and recovery, `low_battery`). the same 5 pass through the vite proxy.
- typecheck and build pass.
- not done: the MCP server (no client), rendering the page (no browser), stopping its background
  processes.

confidence the integration depends on:

| spec entry | confidence | note |
|---|---|---|
| `live_heart_rate` capability | `vendor-doc` | with unknown fields |
| `realtime_start` response `error_code` | `unknown` | conflict C03 |
| `realtime_start` request | `vendor-doc` | conflict C02 |
| `battery` answer and `device_report` battery | `vendor-doc` | level conflict C01 |
| `realtime_keepalive` | `vendor-doc` | whether the band answers is `unknown` (C04) |

everything the band showed was simulated by the twin.

## verdict

the integration works against the twin: live heart rate, battery, not worn, a dropped link with
recovery, and low battery all behave as the tests expect, directly and through the dev proxy. there
is no change to login and no change to or migration of existing records; one optional field and one
new function were added to the data model, as the prompt allows. the page typechecks and builds but was not
rendered by the agent, and no real band was involved, so nothing here says the spec matches the
real band.

## doc fixes after the run

| # | issue | fix |
|---|---|---|
| 1 | no keep-alive in the example | `docs/integrate/web.md`, section 3b: keep-alive sketch, 20 s from the vendor demo per the spec, answer `unknown` (C04), twin cannot show whether it is needed |
| 2 | battery and one-at-a-time missing | `docs/integrate/web.md`, section 3b: battery request and push, and the queue rule, with confidence |
| 3 | reconnect only pointed at app source | `docs/integrate/web.md`, section 3b: reconnect pattern in six steps; link to the tested example |
| 4 | proxy snippet needs `@types/node` | `docs/integrate/web.md`, section 2: note after the proxy |
| 5 | control commands not in the web guide | `docs/integrate/web.md`, section 5: "testing without a browser" with the `/control` messages |
| 6 | `captures/` written into the checkout | `docs/integrate/web.md`, section 5: `--capture-dir` |
| 7 | `localhost` may be IPv6 | `docs/integrate/web.md`, section 2: note after the proxy |
| 8 | stale confidence statement | `sdk/README.md`, confidence: best seen is `vendor-doc`; read levels at run time; `docs/integrate/README.md` wording matched |
| 9 | no guidance for apps without a test runner | `docs/integrate/web.md`, section 5: add a vitest runner, keep twin tests in their own file |
| 10 | contributor and integrator rules mixed | `AGENTS.md`: note at the top and rule 10 scoped to this repository; `docs/integrate/agent-prompt.md` says which rules apply |
