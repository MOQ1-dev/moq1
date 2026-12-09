# templates

the data behind the eight templates of the playground studio. the "who it is for" pages are in
[docs/templates/](../../docs/templates/README.md) and the agent prompts in
[prompts/templates/](../../prompts/README.md).

## layout

one folder per template, named after its id:

```text
apps/templates/<id>/
  template.json   what the studio needs
  brand.json      the white-label brand file
```

`template.json` fields:

| field | meaning |
|---|---|
| `id` | the folder name. it is also the `t=` value of the studio link. |
| `title`, `summary`, `appName` | words in exactly four languages: `en`, `pt-BR`, `es`, `fr`. |
| `modules` | module ids the app shows. each must be one of the studio's `MODULE_IDS`. |
| `keyWidgets` | the modules shown first in the preview. a subset of `modules`. |
| `background` | the studio background (`plain`, `tinted` or `gradient`). |
| `devices` | the device ids the template is made for (`band-qc-01`, `ring-qc-01`). |
| `samples` | per device, the recording to play (`recording`) and its `speed` (1, 10 or 60). |
| `minors` | true when the users are children. only `school` sets it. |

`brand.json` follows [apps/whitelabel-web/brand.schema.json](../whitelabel-web/brand.schema.json):
its `name` is the english `appName` and its `features` are the template's `modules`.

## how the studio loads them

[apps/playground/src/studio/templates.ts](../playground/src/studio/templates.ts) bundles both
files of every folder at build time. nothing is fetched while the studio runs. the order of the
picker is `TEMPLATE_ORDER` in the same file.

## add one

1. make the folder `apps/templates/<id>/` with a `template.json` and a `brand.json`.
2. add the id to `TEMPLATE_ORDER`.
3. write the page `docs/templates/<id>.md`, link it from `docs/templates/README.md`, and write the
   prompt `prompts/templates/<id>.md` (list it in the four `prompts/README` files).
4. run `uv run pytest -q tests/test_templates.py` and the studio's own tests.
