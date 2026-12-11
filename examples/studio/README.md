# studio examples

two `moq1.app.json` files, the config the studio of `/playground/` writes. the format is
[schemas/moq1.app.schema.json](../../schemas/moq1.app.schema.json); a key you leave out takes the
template's value.

| file | what it is |
|---|---|
| `starter.moq1.app.json` | the smallest valid file: the four required keys, so everything else is the starter's |
| `gym.moq1.app.json` | the gym template with a name, a look, brazil as the country and every key spelled out |

```sh
uv run moq1 app validate examples/studio/gym.moq1.app.json
uv run moq1 app new --from examples/studio/gym.moq1.app.json
```

`app validate` prints the studio link, which opens the same app in the studio preview. `app new`
copies the white-label web app to `apps/peak-club`, with the config's brand, then runs it against
the twin (the data is simulated; only a few commands are verified on a real band and ring so far). add
`--no-run` to generate only. modules the web app does not have as such are listed as preview only.
