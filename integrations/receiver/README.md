# local webhook receiver

a small python script (standard library only) for trying the app's webhook on your own computer.

```sh
python3 integrations/receiver/receive.py
```

it listens on `127.0.0.1:8787` (this computer only), prints each `moq1.session.v1` payload and
answers `204`. options: `--port N`, and `--fail-first N` to answer HTTP 500 to the first `N` posts so
you can watch the app's outbox fill and drain.

then open the app with an example brand that points at it, for example
`http://localhost:5173/?brand=gym-chain`, finish a workout, and read the payload in the terminal.

[samples/](samples/) holds one example payload per event. the payload fields are described in
[../README.md](../README.md). this is a test tool, not a production receiver: it keeps nothing and
checks nothing beyond the schema name.
