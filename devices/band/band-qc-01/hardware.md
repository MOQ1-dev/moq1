# band-qc-01 hardware

everything here is a claim from the maker's own documents (`vendor-doc`). nothing has been
measured on a real unit yet. unknowns are marked as unknown.

## sensors and radio

| sensor | part | confidence | source |
|---|---|---|---|
| bluetooth radio SoC | nordic nRF54L15 | vendor-doc | `vendor-catalogue` |
| optical heart-rate and SpO2 sensor (PPG) | goodix GH3026 | vendor-doc | `vendor-catalogue` |
| 6-axis accelerometer and gyroscope | ST LSM6DSO | vendor-doc | `vendor-catalogue` |

the catalogue page is matched to this band by its chip list, not by name.

| item | value | confidence | source |
|---|---|---|---|
| radio | bluetooth LE, bluetooth 5.0 | vendor-doc | `vendor-user-manual` |
| temperature sensor | unknown part. the protocol family can report temperature; no bytes are documented. | unknown | see `device.yaml` gaps |
| MTU and notification size | unknown | unknown | not stated in any source |

## battery and charging

| item | value | confidence | source |
|---|---|---|---|
| battery capacity | unknown | unknown | |
| battery life | the catalogue claims "up to 30 days". unverified. | vendor-doc | `vendor-catalogue` |
| water resistance | the catalogue claims IP68. unverified. | vendor-doc | `vendor-catalogue` |
| charging | magnetic USB cable; red light while charging, green when full | vendor-doc | `vendor-user-manual` |
| certifications | unknown | unknown | |

## measures the maker documents beyond the basics

the maker's SDK for this protocol family also has blood pressure and blood sugar features. the
spec now lists them as estimates, not medical, tagged verified or unverified, and off by default in
apps (see [docs/measures.md](../../../docs/measures.md)).
