# existing-app-web

a tiny throwaway web app that stands in for "the app a team already has". it exists so you, or
your agent, can practise adding a wearable to an app you did not write.

it has:

- **its own login** (`src/auth.ts`): a username kept in `localStorage`. no password, no server.
- **its own data model** (`src/model.ts`): workouts typed in by hand (`Workout`: user, kind, day,
  minutes), stored per user in `localStorage`.
- **a "my activity" page** (`src/main.ts`): add, list and remove workouts, with a total.

plain vite and vanilla typescript. do not change the login or the data model in a way that breaks
existing users: extend them.

## the band (band-qc-01, simulated)

on the "my activity" page, **connect band (simulated)** shows live heart rate and battery.
**start band workout** then **finish workout** stores a workout with the average heart rate.

- `src/band/band.ts`: connection, reconnect after a dropped link, live heart rate and battery. no
  protocol bytes: UUIDs, command ids and layouts come from the MOQ1 SDK (`@moq1/sdk`, linked from
  `../../sdk/ts`).
- `src/band/session.ts`: turns readings into minutes and an average.
- `src/band/panel.ts`: the page section.
- `src/model.ts`: workouts gained an **optional** `band` field (average, sample count, device id,
  `source`, `confidence`, spec fields that are `unknown`). old records are untouched. `src/auth.ts`
  is unchanged.
- `vite.config.ts`: a dev-only proxy `/twin` to the twin, which refuses other web pages' `Origin`.

everything the band shows is **simulated** by the device twin; only a few commands are verified on a
real band and ring so far. run it:

```sh
uv run --directory /path/to/moq1 moq1 twin band-qc-01   # in one terminal
npm run dev                                             # then press the connect button
npm test              # unit tests with a fake socket; the twin tests are skipped
npm run test:twin     # same flows against the live twin (heart rate, not worn, dropped link, low battery)
```

`npm test` needs no twin: `test/twin.integration.test.ts` skips itself unless `MOQ1_TWIN_URL` is
set. `npm run test:twin` sets it to `ws://127.0.0.1:4242` (the twin must be running).
`npm run test:twin-via-vite` points it at the dev server's `/twin` proxy
(`ws://localhost:5180/twin`, start `npm run dev` first; use `localhost`, which vite may bind to
IPv6 only). CI runs typecheck, `npm test` and the build, without a twin.

## run

```sh
npm install
npm run dev          # http://localhost:5180
npm run typecheck
npm run build
```

data lives in your browser's `localStorage` only. clear it from the browser's developer tools to
start over.
