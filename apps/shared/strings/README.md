# strings

every text the white-label app shows, as platform-neutral json: the web app reads these files today,
the android and ios apps can read the same ones later. one file per language.

## files

- `en.json`: english, the source of truth.
- `pt-BR.json`, `es.json`, `fr.json`: translations. each one is translated from english; if they
  differ, english wins. the key `footer.translation` says so in each language.

## format

- flat keys (`"status.connected": "Connected"`), no nesting.
- `{name}` placeholders are filled in by the app. a translation must keep exactly the same
  placeholders as english.
- plurals are pairs: `<base>.one` and `<base>.other` (for example `count.night.one` and
  `count.night.other`), with `{count}` in the text.
- `_meta` describes the language:

```json
"_meta": { "code": "pt", "label": "PT-BR", "locale": "pt-BR", "order": 2 }
```

  - `code`: the two-letter code used by `?lang=` in the url (and by the front door).
  - `label`: what the language switcher shows.
  - `locale`: used for number, date and list formats and for the page's `lang` attribute.
  - `order`: position in the switcher. english is 1; a new language goes after the others.
- a key missing from a translation shows the english text at runtime, but the test below fails, so
  nothing ships with a gap.
- technical data (command names, field names, hex, uuids, confidence tags) is not translated.

## add a language

1. copy `en.json` to `<locale>.json` (for example `de.json`).
2. set `_meta`: a new `code`, `label` and `locale`, and an `order` after the existing ones.
3. translate the values. keep the `{placeholders}` and the `.one`/`.other` pairs.
4. run the test: `npm --prefix apps/whitelabel-web test`. it reads every file in this folder and
   fails on a missing, extra or empty key, different placeholders or incomplete `_meta`.
5. done: the app finds the file and adds the language to the switcher. no code change.
