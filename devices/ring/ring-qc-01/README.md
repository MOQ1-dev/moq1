# ring-qc-01

EN · [PT](README.pt-BR.md) · [ES](README.es.md) · [FR](README.fr.md)

a smart ring you wear on a finger. it measures, your app shows. category `ring`, protocol family
`qc-wireless`, maker `maker-a`. estimates, not medical: [every measure](../../../docs/measures.md).

![photo coming](photo-placeholder.svg)

photos are coming. the grey box is a placeholder.

## what is inside

| part | what it does | confidence |
|---|---|---|
| radio chip | bluetooth LE | `unknown` (part not known) |
| optical sensor | heart rate and SpO2 | `unknown` (part not known) |
| motion sensor | touch and gesture control | `unknown` (part not known) |
| temperature sensor | skin temperature | `unknown` (part not known) |

no source in hand names the ring's chips, so no part is listed. ring sizes are not known either.
more in [hardware.md](hardware.md).

## a second device in hours

this ring shares its bluetooth protocol family with the band, so its spec only adds what differs:
touch and gesture control, a feature query and skin temperature. everything else (set time,
battery, heart rate, steps, find device, the histories) is inherited from `qc-wireless`. open
[device.yaml](device.yaml) to see how short that is.

## what you can build

- a live heart-rate and skin-temperature display for a coach or a wellness programme.
- a sleep summary: last night, the week, the trend.
- a step and activity tracker with your own brand.
- a touch and gesture settings screen (what a tap or a flick does, how strong it must be).
- a find-my-ring button.

start from the white-label app ([apps/whitelabel-web/](../../../apps/whitelabel-web/)), or from
the generated SDK ([sdk/README.md](../../../sdk/README.md)).

## every measure, and what you can switch

heart rate, HRV, SpO2, stress, steps, sleep, skin temperature, battery, find-device and time sync,
plus touch control and every other measure the maker documents (blood pressure, blood sugar,
lipids, ECG, menstruation), each tagged verified or unverified and "estimate, not medical" where
it applies. medical ones are off by default in apps. the full table, what an app can switch on or
off and the disclaimer: [docs/measures.md](../../../docs/measures.md).

## twin and verification status

| what | status |
|---|---|
| twin | speaks the whole spec: 28 commands the app sends and 1 report the ring sends (29 in total). run it: `uvx --from . moq1 twin ring-qc-01`. |
| real ring | only a few commands are verified on a real ring so far (2026-12-11: firmware and hardware version, the step-history request; the heart-rate, HRV, sleep, SpO2 and temperature history, touch control and device support requests were answered and decoded, but their fields were not checked one by one); live heart rate, battery, set_time and most fields are not. see [verification/](verification/). |
| skin temperature | the scale of the raw value is unknown: the sources disagree. see the gaps in [protocol.md](protocol.md). |
| touch control | layouts come from the maker's ring guide and library; the twin's answers to a write are a guess. |
| sleep, SpO2, HRV history | inherited from the platform. the ring guide does not mention them, so a real ring may not answer. |

build against the twin first. where the protocol docs mark a field `unknown`, do not depend on it.

## get one

[reserve / notify me](https://moq1.dev/reserve). reservations open soon; this repository takes no
payments. buyers must be 18 or older, or order through a parent or guardian. sizes and steps are
in [ORDERING.md](../../../ORDERING.md).

## this folder holds

- `device.yaml`: the protocol spec for this device. it `extends: qc-wireless` and adds or
  overrides only what differs from the platform.
- `hardware.md`: sensors, battery, radio; unknowns marked as unknown.
- `protocol.md`, `protocol.txt`, `commands/*.md`: generated from the merged spec by
  `tools/gen_docs.py`. never edit by hand.
- `SOURCES.md`: every source used, with links, and where sources disagree.
- `recordings/`: a synthetic sensor session as JSONL.
- `photo-placeholder.svg`: a plain placeholder until real photos exist.
- `README.pt-BR.md`, `README.es.md`, `README.fr.md`: translations of this page.
