# privacy regions

`regions.json` lists the regions the white-label apps know about and the privacy defaults each one starts from: sharing off, explicit opt-in consent, export and delete always offered, and, where the compliance checklist says so, a response deadline for user rights, a minimum age and the languages the notice must be in.

it is generated. never edit it by hand. the data comes from `docs/compliance/checklist.yaml` (the `app_defaults` block of each region); to change it, edit the checklist and run:

```sh
uv run python tools/gen_privacy_regions.py
```

`uv run python tools/gen_privacy_regions.py --check` exits 1 when the file is stale; CI and `tests/test_privacy_regions.py` run it.

## how apps use it

- `brand.json` has a `region` field. the app picks the entry with that id.
- a missing or unknown region means the `strictest` entry (id `unknown`).
- the entry's `regimes` point to the pages in `docs/compliance/`; its `defaults` set what the app starts from. sharing is never on by itself, in any region.
- the android and ios apps reuse this same file. do not copy the numbers into app code.

not legal advice. see the `disclaimer` field in the file and `docs/compliance/README.md`.
