# sleep-programme

**scenario.** a fictional sleep coaching programme ("evenfall sleep programme") has people wear the
band at night. in the morning they open the app, which reads the night from the band, and the
programme's server receives the night so a coach can follow trends.

**brand.** deep indigo and soft lavender, an original crescent-moon logo. features: sleep, history,
integrations. no workouts and no live view: this brand is only about nights.

**what it sends.** `sleep.synced` to `http://127.0.0.1:8787/sleep`: for each new or changed night,
the date, start, end, total minutes and minutes per stage. opening sleep again without new data
sends nothing. no names or addresses. the payload is described in
[../README.md](../README.md#payload-moq1sessionv1).

## try it

```sh
uv run moq1 twin band-qc-01                          # terminal 1: the simulated band
python3 integrations/receiver/receive.py             # terminal 2: prints the webhook payload
npm --prefix apps/whitelabel-web run dev             # terminal 3
```

open `http://localhost:5173/?brand=sleep-programme`. the sleep tab reads the twin's sleep log and
the payload appears in terminal 2. a stage the spec does not name shows up as a number in the
payload. history and the CSV export hold the nights.

to make it yours, copy `brand.json` and `logo.svg` and follow
[the fork guide](../../docs/white-label/fork-and-build.md). `brand.json` is public: no tokens in it.
