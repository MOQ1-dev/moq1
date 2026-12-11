# band-qc-01

EN · [PT](README.pt-BR.md) · [ES](README.es.md) · [FR](README.fr.md)

a screenless activity tracker you wear on the wrist. it measures, your app shows. category `band`,
protocol family `qc-wireless`, maker `maker-a`. estimates, not medical: [every measure](../../../docs/measures.md).

![band-qc-01, black, silicone strap](images/band-front-black-silicone.webp)
![band-qc-01, rose gold, silicone strap](images/band-front-rosegold-silicone.webp)
![band-qc-01, black, nylon strap](images/band-angle-black-nylon.webp)

![underside: the green heart-rate LEDs and the charging contacts](images/band-underside-sensors-silicone.webp)
![underside with the nylon strap](images/band-underside-sensors-nylon.webp)
![band-qc-01, rose gold, nylon strap](images/band-angle-rosegold-nylon.webp)

product photos supplied by the maker for commercial use (see [docs/assets.md](../../../docs/assets.md)).
the underside shows the optical sensor's green LEDs, which light up while it measures.

## what is inside

| part | what it does | confidence |
|---|---|---|
| nordic nRF54L15 | bluetooth LE radio chip | `vendor-doc` |
| goodix GH3026 | optical sensor for heart rate and SpO2 | `vendor-doc` |
| ST LSM6DSO | 6-axis motion sensor (accelerometer and gyroscope) | `vendor-doc` |

every part is a claim from the maker's own documents. none is `verified` on a real unit. more in
[hardware.md](hardware.md).

## what you can build

- a live heart-rate display for a gym class or a coach.
- a sleep summary: last night, the week, the trend.
- a step and activity tracker with your own brand.
- a find-my-band button that makes the band buzz.

start from the white-label app ([apps/whitelabel-web/](../../../apps/whitelabel-web/)), or from
the generated SDK ([sdk/README.md](../../../sdk/README.md)).

## every measure, and what you can switch

heart rate, HRV, SpO2, stress, steps, sleep, battery, find-device and time sync, plus every other
measure the maker documents (blood pressure, blood sugar, lipids, ECG, menstruation), each tagged
verified or unverified and "estimate, not medical" where it applies. medical ones are off by
default in apps. the full table, what an app can switch on or off and the disclaimer:
[docs/measures.md](../../../docs/measures.md).

## twin and verification status

| what | status |
|---|---|
| twin | speaks the whole spec: 25 commands the app sends and 1 report the band sends (26 in total). run it: `uvx --from . moq1 twin band-qc-01`. |
| real band | only a few commands are verified on a real band so far (2026-12-11: battery, firmware and hardware version, step history; the heart-rate, HRV, sleep and SpO2 history requests were answered and decoded, but their fields were not checked one by one); live heart rate, set_time and most fields are not. see [verification/](verification/). |
| temperature | unknown: no source documents its bytes. see the gaps in [protocol.md](protocol.md). |

build against the twin first. where the protocol docs mark a field `unknown`, do not depend on it.

## get one

[reserve / notify me](https://moq1.dev/reserve). reservations open soon; this repository takes no
payments. buyers must be 18 or older, or order through a parent or guardian. sizes and steps are
in [ORDERING.md](../../../ORDERING.md).

## this folder holds

- `device.yaml`: the protocol spec for this device. it `extends: qc-wireless` and adds or
  overrides only what differs from the platform.
- `hardware.md`: sensors, battery, radio, certifications; unknowns marked as unknown.
- `protocol.md`, `protocol.txt`, `commands/*.md`: generated from the merged spec by
  `tools/gen_docs.py`. never edit by hand.
- `SOURCES.md`: every source used, with links, and where sources disagree.
- `recordings/`: sensor sessions as JSONL.
- `images/`: product photos (webp, web-sized).
- `README.pt-BR.md`, `README.es.md`, `README.fr.md`: translations of this page.
