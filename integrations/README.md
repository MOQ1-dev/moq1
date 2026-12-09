# integrations

ready-made brand files for the white-label web app, a local receiver for its webhook, and the
description of what the webhook sends. to fork the app and make it yours, start with the guide:
[docs/white-label/fork-and-build.md](../docs/white-label/fork-and-build.md).

## the three example brands

all three are fictional (no real company, name or logo) and use wellness data only.

| folder | scenario | features | webhook |
|---|---|---|---|
| [gym-chain/](gym-chain/README.md) | a gym chain gives members a band for sessions | live, workouts, history, integrations | `workout.finished` |
| [sleep-programme/](sleep-programme/README.md) | a sleep coaching programme reads nights from the band | sleep, history, integrations | `sleep.synced` |
| [corporate-wellness/](corporate-wellness/README.md) | an employer programme looks at steps and activity in aggregate | live, workouts, history, integrations | none (export) |

try one without copying anything: run the app (see
[apps/whitelabel-web/README.md](../apps/whitelabel-web/README.md)) and open
`http://localhost:5173/?brand=gym-chain`. the id must be lower-case letters, digits and dashes and
must be a folder here that holds a `brand.json`; anything else is ignored with a banner.

## the webhook

set it in `brand.json`:

```json
"integrations": {
  "webhook": { "url": "https://example.com/hooks/moq1", "events": ["workout.finished", "sleep.synced"] }
}
```

the URL must be `https://`. plain `http://` is accepted only for `127.0.0.1` and `localhost` (any
port), so the examples can point at the local receiver; any other `http://` URL is refused.

`brand.json` is public: the browser downloads it, and so can anyone who opens your site. never put a
secret, a token or a password in it, not even inside the URL. if your receiver needs
authentication, put a small server of your own in front that accepts the call and adds the secret
on its side.

when a workout ends, or sleep nights are read from the band and at least one is new or changed, the
app sends one `POST` with `Content-Type: application/json`. your server must allow cross-origin
calls (CORS, including the `OPTIONS` preflight), because the call comes from the browser.

### payload `moq1.session.v1`

wellness numbers and times only. there are no names, no emails and no device addresses; `device.id`
is the spec id of the device model (or `null` when the app could not tell), not a serial number.
times are ISO 8601 in UTC from the browser's clock. complete examples are in
[receiver/samples/](receiver/samples/).

| field | meaning |
|---|---|
| `schema` | always `moq1.session.v1`. a breaking change gets a new value, so check it. |
| `event` | `workout.finished` or `sleep.synced`. |
| `id` | stable across retries. use it to drop duplicates. |
| `sentAt` | when the app built the payload. |
| `device` | `{ "id": string or null, "platform": string }`. |
| `workout` | only for `workout.finished`: `startedAt`, `endedAt`, `durationSec`, `activeSec` (without link drops), `avgHr`, `maxHrSeen` (bpm or `null`), `samples`, `steps` (or `null`), `zoneSec` (six numbers: zone 0 to 5), `linkDrops`, `maxHrSetting` (the setting the zones come from). |
| `sleep` | only for `sleep.synced`: `nights`, a list of `date` (the day the night ended), `start`, `end`, `totalMinutes`, `stages` (`{ "stage", "minutes" }`; a stage the spec does not name is a number). |

heart-rate zones are percentages of `maxHrSetting`, an assumption you set in `brand.json`, not
medical advice. values from a device whose spec fields are below `verified` confidence are only as
reliable as that label; the app shows the confidence in "about this connection".

### delivery

the request has a 10 second timeout. a failed delivery (no answer, a network error, or any status
outside 200 to 299) goes to an outbox in the browser's storage. queued items are retried with
backoff (30 seconds, doubling, at most an hour) on the next event and when the app starts, and the
integrations tab has a **retry now** button. the outbox keeps 20 items per webhook URL, and each
pass retries at most 5 of them, oldest first. when a URL's queue is full its oldest item is dropped
and counted ("dropped" in the tab), so a long outage loses data. a brand only sees and retries its
own URL's items. delivery is therefore
at least once: expect duplicates and use `id`.

### try it locally

```sh
python3 integrations/receiver/receive.py             # terminal 1: prints what arrives
python3 integrations/receiver/receive.py --fail-first 2   # or: answers 500 twice, to see the outbox
```

see [receiver/README.md](receiver/README.md).

## export

the integrations tab downloads the history saved in the browser as CSV (workouts and sleep in two
files) or JSON (schema `moq1.history.v1`, same record shapes as the webhook). CSV cells that start
with `=`, `+`, `-` or `@` get a leading apostrophe so spreadsheets do not run them as formulas.
