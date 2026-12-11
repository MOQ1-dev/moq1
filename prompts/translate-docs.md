# translate docs

## when to use

you want a document (the README, start-here, ordering or another page) available in portuguese
(`pt-BR`), spanish (`es`) or french (`fr`), or an existing translation is out of date.

## the prompt

```text
read AGENTS.md first and follow it. answer me in the language i write to you in; keep code,
commands and file names as they are.

goal: translate <source file, e.g. docs/start-here.md> into <pt-BR | es | fr>, or update the
existing translation after the english changed.

rules:
- where it goes: root READMEs are README.<lang>.md (README.pt-BR.md, README.es.md,
  README.fr.md); pages under docs/ go to docs/<lang>/<name>.md (look at the existing
  translations and copy their layout); device pages are README.<lang>.md in the device folder.
- the first line of the translation must be exactly
  `<!-- translation-of: <source path> @ <full 40-character commit sha> -->`
  where the sha is the commit of the source you translated from
  (`git log -1 --format=%H -- <source path>`). when you update a translation, set the sha to
  the latest commit of the source.
- say near the top, in the translation's language, that it is translated from english and that
  the english wins if they differ.
- keep untouched: code blocks, shell commands, file names, links' targets, URLs, UUIDs, JSON and
  the tagline MOQ: 1. translate only prose and link text. keep the language switcher line of
  READMEs and the lines the repo tests pin (see TRANSLATIONS in tests/test_repo_docs.py).
- all prose is lowercase, in every language, as in the english source.
- own words and the builder's tone: plain, short, no word-for-word calques. do not add facts that
  are not in the english. do not name the factory, band maker or band model.
- never invent protocol bytes or change a confidence label, a number or a command.
- every measure is tagged: verified or unverified, and "estimate, not medical" where it applies (see docs/measures.md); medical measures (blood pressure, blood sugar, lipids, ECG) and menstruation stay off by default; no diagnosis, no medical claims.

then run `python tools/translation_check.py` and `uv run pytest -q` and report the result.
```

## what the agent will do

- read the english source and any existing translation of it.
- write or update the translated file with the `translation-of` header.
- leave code, commands and the tagline exactly as in english.
- run the translation check and the tests.

## how to check it worked against the twin

a translation has no protocol behaviour, but it must still be true to the product, so test the
commands it quotes:

1. `python tools/translation_check.py` prints no warning for your file. it warns (never fails)
   when the sha is missing, not in the history, or older than the source.
2. `uv run pytest -q` passes; it pins the first-line marker and the command lines of the
   translations.
3. run every command the translation shows, for example `uvx --from . moq1 twin band-qc-01`
   (panel at http://localhost:4242) and `uv run moq1 device send battery --sim --json`. they
   must work exactly as written.
4. with MCP `get_state` you can confirm any claim about the twin the page makes (link, battery,
   faults).
5. `git diff` shows no changed code block, command or URL compared with the english.
6. ask a native speaker, if you can: the agent's draft is a draft.
