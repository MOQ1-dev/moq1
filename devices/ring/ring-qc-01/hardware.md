# ring-qc-01 hardware

almost nothing about the ring's hardware is known: the sources in hand describe its bluetooth
protocol, not its parts. unknowns are marked as unknown. nothing has been measured on a real unit.

## sensors and radio

| sensor | part | confidence | source |
|---|---|---|---|
| bluetooth radio SoC | unknown | unknown | not stated |
| optical heart-rate and SpO2 sensor (PPG) | unknown | unknown | not stated |
| motion or touch sensor (touch and gesture control) | unknown | unknown | `vendor-ring-guide` implies one exists |
| skin-temperature sensor | unknown | unknown | `vendor-ring-guide` describes a manual measurement |

| item | value | confidence | source |
|---|---|---|---|
| radio | bluetooth LE | vendor-doc | the protocol family is a bluetooth LE one |
| ring size | unknown. which sizes exist and how one is chosen is not in any source in hand. | unknown | |
| MTU and notification size | unknown | unknown | not stated in any source |

## find device

community API notes say the find-device command lights the ring's green LED for about 10 seconds
(source: <https://colmi.puxtril.com/commands/>, `community-api-notes`, confidence `community`).
the spec keeps the platform's find-device command unchanged; this is only a note on what the ring
does when it receives it. the twin emits a find-device event and has no LED.

## battery and charging

| item | value | confidence | source |
|---|---|---|---|
| battery capacity | unknown | unknown | |
| battery life | unknown | unknown | |
| water resistance | unknown | unknown | |
| charging | unknown | unknown | |
| certifications | unknown | unknown | |

## measures the maker documents beyond the basics

the maker's SDK for this protocol family also has blood pressure and blood sugar features. the
spec now lists them as estimates, not medical, tagged verified or unverified, and off by default in
apps (see [docs/measures.md](../../../docs/measures.md)).
