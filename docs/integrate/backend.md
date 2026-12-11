# backend only: receive the data, change nothing in your app

if your app already has its own login, storage and screens and you would rather not add bluetooth
to it, let the **white-label web app** talk to the band and send the results to your server. your
app then reads the data from your backend like any other.

read [README.md](README.md) first for the routes and the confidence caveat. the white-label app
can run against the twin (simulated) or a real band over web bluetooth in chrome. only a few
commands are verified on a real band and ring so far.

## what you get

| route | when it fires | what arrives |
|---|---|---|
| webhook, event `workout.finished` | a workout ends in the app | one workout summary |
| webhook, event `sleep.synced` | sleep nights are read from the band and at least one is new or changed | a list of nights with stages |
| export (CSV or JSON) | the user presses a button in the integrations tab | the history saved in the browser |

what is **not** sent: heart-rate samples, steps series, SpO2, HRV or temperature series. the webhook
carries summaries only. for other series, use the SDK in your own front end ([web.md](web.md)) or
the CLI and MCP server for tests.

the webhook payload holds wellness numbers and times only: no names, no emails, no device addresses.
it also does **not** say whether the data came from the twin or from a real band, so give test runs
a different URL from production.

## the webhook

set it in the brand file (`brand.json`) of the white-label app:

```json
"integrations": {
  "webhook": { "url": "https://example.com/hooks/moq1", "events": ["workout.finished", "sleep.synced"] }
}
```

rules that matter to your server (the complete description is in
[integrations/README.md](../../integrations/README.md)):

- the URL must be `https://`; plain `http://` is accepted only for `127.0.0.1` and `localhost`.
- `brand.json` is public. **never put a secret or a token in it, not even in the URL.** if your
  server needs authentication, run a small server of your own in front that accepts the call and
  adds the secret on its side.
- the call comes from the browser, so your server must allow cross-origin requests (CORS), including
  the `OPTIONS` preflight.
- delivery is at least once. a failure is retried with backoff from the browser's outbox, so you
  will see duplicates. the payload's `id` is stable across retries: use it to drop duplicates.
- check the `schema` field: it is always `moq1.session.v1`, and a breaking change gets a new value.

### payload `moq1.session.v1`

```json
{
  "schema": "moq1.session.v1",
  "event": "workout.finished",
  "id": "workout.finished:1790000000000",
  "sentAt": "2026-09-21T14:41:10.000Z",
  "device": { "id": "band-qc-01", "platform": "qc-wireless" },
  "workout": {
    "startedAt": "2026-09-21T14:00:00.000Z",
    "endedAt": "2026-09-21T14:41:10.000Z",
    "durationSec": 2470,
    "activeSec": 2440,
    "avgHr": 128,
    "maxHrSeen": 171,
    "samples": 2380,
    "steps": 3120,
    "zoneSec": [120, 600, 900, 640, 180, 0],
    "linkDrops": 1,
    "maxHrSetting": 185
  }
}
```

`sleep.synced` carries `sleep.nights[]` instead of `workout`, each with `date`, `start`, `end`,
`totalMinutes` and `stages` (`{ "stage": "light" | "deep" | "rem" | "awake" | <number>, "minutes" }`).
complete examples: [integrations/receiver/samples/](../../integrations/receiver/samples/). a
`stage` that is a number is a stage the spec has no name for. heart-rate zones are percentages of
`maxHrSetting`, a setting and not a measurement, and not medical advice.

to store it in the shape the rest of these docs use, map it to `moq1.wellness.v1`: the table in
[README.md](README.md) ("how it relates to the webhook payload") lists every rename, and
`tests/test_wellness_schema.py` runs both sample payloads through that mapping.

## try it on your computer

the repository has a local receiver written with the python standard library only:

```sh
python3 integrations/receiver/receive.py                  # prints each payload, answers 204
python3 integrations/receiver/receive.py --fail-first 2   # answers 500 twice, to watch the outbox
```

it listens on `127.0.0.1:8787`. start the white-label app and the twin ([fork-and-build.md](../white-label/fork-and-build.md),
[apps/whitelabel-web/README.md](../../apps/whitelabel-web/README.md)), open
`http://localhost:5173/?brand=gym-chain` (an example brand that points at the receiver), finish a
workout and read the payload in the terminal. the receiver is a test tool: it keeps nothing and
checks only the schema name.

your own receiver can be any HTTP endpoint that:

1. answers `OPTIONS` with the CORS headers and `POST` with a `2xx` status;
2. checks `schema == "moq1.session.v1"`;
3. stores the record keyed by `id` (so a retry does nothing);
4. answers fast: the app waits 10 seconds, then queues the call for a retry.

## export instead of webhook

the integrations tab of the white-label app downloads what is saved in the browser:

- **CSV**, two files, `workouts` and `sleep`. cells that start with `=`, `+`, `-` or `@` get a
  leading apostrophe so a spreadsheet does not run them as formulas; strip it on import if you
  parse the file yourself.
- **JSON**, schema `moq1.history.v1`, with `workouts` and `sleep` in the same record shapes as the
  webhook, oldest first.

use the export for a one-off import or when you cannot host a receiver.

## when this route is not enough

if you need live heart rate inside your own screens, a series the webhook does not carry, or the
band to be paired from your own app, use the SDK ([web.md](web.md)) or a port
([other-languages.md](other-languages.md)). both can still end in the same backend: store records
in the `moq1.wellness.v1` shape and your server sees the same data from either path.
