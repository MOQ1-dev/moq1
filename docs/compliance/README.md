# compliance guide

last checked: 2026-12-09

short, practical pages on the privacy rules that touch a consumer wellness app built on a MOQ1 band (heart rate, HRV, SpO2, steps, sleep, temperature). health-type data is treated as sensitive everywhere. if you cannot tell where your users are, use the strictest defaults in [checklist.yaml](checklist.yaml): explicit opt-in consent, data on the device, no third-party sharing, delete on request, breach notice within 72 hours.

## pages

| region | page |
|---|---|
| european union and united kingdom (GDPR, UK GDPR, DPA 2018) | [eu-uk-gdpr.md](eu-uk-gdpr.md) |
| brazil (LGPD) | [brazil-lgpd.md](brazil-lgpd.md) |
| china (PIPL) | [china-pipl.md](china-pipl.md) |
| canada (PIPEDA, plus a pointer to provincial laws) | [canada-pipeda.md](canada-pipeda.md) |
| australia (Privacy Act 1988, APPs) | [australia-privacy-act.md](australia-privacy-act.md) |
| united states, health privacy (HIPAA) | [us-hipaa.md](us-hipaa.md) |
| united states, FTC health breach notification rule | [us-ftc-hbnr.md](us-ftc-hbnr.md) |
| washington my health my data act | [us-washington-mhmda.md](us-washington-mhmda.md) |
| california (CCPA and CPRA) | [us-california-ccpa-cpra.md](us-california-ccpa-cpra.md) |
| other us states | [us-other-states.md](us-other-states.md) |

## format

every page has the same shape: does it apply, what counts as health data, what you must do (consent, notices, where data may live, deletion and user rights, breaches), what MOQ1 gives you, sources. sources are official regulator or statute pages only, with a "last checked" date. prose is lowercase except acronyms and official titles. the last line of every page is the disclaimer.

## machine-readable checklist

[checklist.yaml](checklist.yaml) holds the same content as structured data, one entry per region and regime, plus the `strictest_defaults`. read it with:

```sh
uv run moq1 compliance <region> --json
```

agents using the MCP server get the same through the tool `compliance_checklist`. the white-label apps' privacy defaults are generated from checklist.yaml, so keep its keys stable.

every region, and the `strictest_defaults`, also has an `app_defaults` block: what the white-label apps start from (sharing off, explicit opt-in consent, the response deadline for user rights, a minimum age and notice languages, where the pages above give them). `uv run python tools/gen_privacy_regions.py` builds [apps/shared/privacy/regions.json](../../apps/shared/privacy/README.md) from it; never edit that file by hand. see [privacy in the white-label apps](../white-label/privacy.md).

## how to extend

1. add a page here following the format above, with official sources only.
2. add a regime entry (id, name, page, health_data, applies_when, must_do, sources, last_checked) under its region in checklist.yaml; add the region if it is new.
3. add a row to the table above.
4. run `uv run pytest tests/test_compliance.py`.

laws change. when you re-check a page, update its "last checked" date and the entry's `last_checked` together.

not legal advice; MOQ1 is not responsible for the builder's compliance.
