# qc-wireless

protocol family shared by a set of rings and bands: 16-byte command packets with an 8-bit sum
checksum on a UART-style GATT service, plus a length-prefixed "big data" channel for long
histories. the open-source community documented it for rings of the same family; see the
`sources` in `platform.yaml`.

- `platform.yaml`: shared framing, checksum, UUIDs and common commands. single source of truth.
- devices on this platform: `devices/band/band-qc-01/` and `devices/ring/ring-qc-01/`.

spec format: `../README.md`. check with `moq1 validate`.
