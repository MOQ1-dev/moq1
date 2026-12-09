# corporate-wellness

**scenario.** a fictional employer programme ("brightwork wellness") gives staff a band for a
company activity challenge. the programme cares about activity in aggregate, not about sleep, so
this is a reduced feature set: no sleep module and no webhook. people watch their live numbers,
record workouts, and the programme collects exports.

**brand.** blue and green, an original bar-chart logo. features: live, workouts, history,
integrations.

**what it sends.** nothing automatically. finished workouts are saved in the browser, and the
integrations tab exports that history as CSV or JSON (see [../README.md](../README.md#export)),
which an HR analytics tool can merge across people. exports hold wellness numbers and times only,
and no names. sleep is not offered, so the sleep export stays empty.

to push the numbers instead of exporting them, add an `integrations.webhook` block to a copy of
`brand.json` (https only, see [../README.md](../README.md)).

## try it

```sh
uv run moq1 twin band-qc-01                          # terminal 1: the simulated band
npm --prefix apps/whitelabel-web run dev             # terminal 2
```

open `http://localhost:5173/?brand=corporate-wellness`. compare the tabs with the other two
examples: the same app, a different brand file.

to make it yours, copy `brand.json` and `logo.svg` and follow
[the fork guide](../../docs/white-label/fork-and-build.md). `brand.json` is public: no tokens in it.
