# gym-chain

**scenario.** a fictional gym chain ("peak pulse gyms") lends members a band. members run a workout
from the app on their phone, and the chain's own system receives a summary when the workout ends
(for class attendance, coaching notes or a leaderboard).

**brand.** warm orange and yellow, an original mountain-and-pulse logo, maximum heart rate 185
for the zones. features: live, workouts, history, integrations.

**what it sends.** `workout.finished` to `http://127.0.0.1:8787/gym`: start, end, duration, average
and highest heart rate, time in each zone, steps, how often the link dropped. no names or
addresses. the payload is described in [../README.md](../README.md#payload-moq1sessionv1).

## try it

```sh
uv run moq1 twin band-qc-01                          # terminal 1: the simulated band
python3 integrations/receiver/receive.py             # terminal 2: prints the webhook payload
npm --prefix apps/whitelabel-web run dev             # terminal 3
```

open `http://localhost:5173/?brand=gym-chain`, go to workouts, start and stop a workout. the
payload shows up in terminal 2, and the integrations tab shows the last delivery. stop the receiver
and finish another workout to see it wait in the outbox; start the receiver and press **retry now**.

to make it yours, copy `brand.json` and `logo.svg`, change the name, colours and URL, and follow
[the fork guide](../../docs/white-label/fork-and-build.md). `brand.json` is public: no tokens in it.
