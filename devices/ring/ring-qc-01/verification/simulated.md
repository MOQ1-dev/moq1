# verification report: ring-qc-01

> **SIMULATED.** this is a practice run against the device twin, not the real band.
> nothing here proves anything about the band; `device.yaml` was not changed.

| | |
|---|---|
| device | ring-qc-01 |
| date | 2026-12-09 |
| run | simulated |
| moq1 | 0.0.1 |
| address | simulated twin (no real band) |
| generated | 2026-12-09 01:50:33 |

## summary

| check | status | targets it would upgrade |
|---|---|---|
| firmware_version | verified | 4 |
| hardware_version | verified | 4 |
| battery | verified | 8 |
| set_time | verified | 7 |
| realtime_heart_rate | verified | 4 |
| realtime_stop | verified | 2 |
| steps | verified | 5 |
| blink | skipped | 0 |
| reboot | skipped | 0 |
| realtime_keepalive | skipped | 0 |
| heart_rate_history | verified | 1 |
| heart_rate_settings | verified | 1 |
| find_device | skipped | 0 |
| hrv_history | verified | 1 |
| sleep_history | verified | 1 |
| spo2_history | verified | 1 |
| touch_control | verified | 1 |
| device_support | verified | 1 |
| temperature_history | verified | 1 |

targets it would upgrade:

- `command:firmware_version`
- `field:firmware_version.response.version`
- `service:device_information`
- `char:device_information.firmware_revision`
- `command:hardware_version`
- `field:hardware_version.response.version`
- `char:device_information.hardware_revision`
- `command:battery`
- `field:battery.response.level`
- `field:battery.response.charging`
- `framing:packet16`
- `checksum:packet16`
- `service:uart`
- `char:uart.write`
- `char:uart.notify`
- `command:set_time`
- `field:set_time.request.year`
- `field:set_time.request.month`
- `field:set_time.request.day`
- `field:set_time.request.hour`
- `field:set_time.request.minute`
- `field:set_time.request.second`
- `command:realtime_start`
- `field:realtime_start.request.data_type`
- `field:realtime_start.request.action`
- `field:realtime_start.response.data_type`
- `command:realtime_stop`
- `field:realtime_stop.request.data_type`
- `command:steps_history`
- `field:steps_history.request.day_offset`
- `field:steps_history.request.reserved_2`
- `field:steps_history.request.first_slot`
- `field:steps_history.request.last_slot`
- `command:heart_rate_history`
- `command:heart_rate_settings`
- `command:hrv_history`
- `command:sleep_history`
- `command:spo2_history`
- `command:touch_control`
- `command:device_support`
- `command:temperature_history`

## conflicts

none.

## open questions

probes ask the band about places where the spec's sources disagree. they only report; `device.yaml` is never edited from a probe.

every answer below is the twin's own behaviour, not evidence about the band.

| question | conflict | status | answer |
|---|---|---|---|
| blink_byte | - | simulated | simulated (the twin's own behaviour, not evidence): the packets were sent and the twin took them; judging the result needs a person |
| hrv_unit | C08 | simulated | simulated (the twin's own behaviour, not evidence): raw values look like milliseconds as read (median within 10-150) |
| spo2_order | C12 | simulated | simulated (the twin's own behaviour, not evidence): (min, max), as the spec says (145 pairs) |
| calories_scale | C06, C13 | simulated | simulated (the twin's own behaviour, not evidence): fewer than 500 steps today; walk a few hundred steps first (flag not seen) |
| steps_reserved_byte | C05 | simulated | simulated (the twin's own behaviour, not evidence): the band ignores byte 5: 0x01 and 0x00 give one answer |
| realtime_error_codes | C03 | simulated | simulated (the twin's own behaviour, not evidence): only ok was reported (ok (raw 0) x15); the band may still have thought it was worn |
| keepalive_response | C04 | simulated | simulated (the twin's own behaviour, not evidence): no answer to a keep-alive, as the spec says |
| error_flag | - | simulated | simulated (the twin's own behaviour, not evidence): the flag never appeared, even after an out-of-range request |

### blink_byte

- asks: which command byte makes the band's light flash?
- how: sends blink with the spec's command byte 0x10, then with 0x0F (the alternative the API notes list), and asks a person whether the light flashed after each. by hand: `moq1 device send blink` then `moq1 device send --hex 0f00000000000000000000000000000f`, watching the light.

### hrv_unit

- asks: what unit are the raw HRV history values in?
- how: reads hrv_history for today and looks at the median of the non-zero raw values.
- figures: median raw value 73 over 3 values

### spo2_order

- asks: in each hourly SpO2 pair, which value comes first: lowest or highest?
- how: reads spo2_history and compares the two values of every hourly pair.

### calories_scale

- asks: what unit are the step-history calories in?
- how: reads today's step history, sums the slot calories and steps, notes the header's calorie_scale_flag and compares the calories per step with what walking burns.
- figures: 0 steps, slot calories 0 raw

### steps_reserved_byte

- asks: does the band care about byte 5 of a step-history request?
- how: sends the step-history request twice for today, once with the spec's value of the reserved byte and once with the vendor app's value, and compares the answers.

### realtime_error_codes

- asks: which error code does a live reading carry off the wrist?
- how: with the band off the wrist, starts heart rate, collects the error_code of the answers for up to 15 s, then stops.

### keepalive_response

- asks: does the band answer a live-measurement keep-alive?
- how: sends realtime_keepalive and listens for 3 s for any packet with the keep-alive command byte, first with nothing running, then while a heart-rate measurement runs.

### error_flag

- asks: does the band ever set the error flag on a command byte?
- how: looks through every packet of this run for a command byte with the error-flag bit set, then sends a step-history request one day past the spec's range and watches 3 s.


## skipped and not upgraded

- set_time: observed, meaning not proven: field:set_time.response.supports_temperature: answered, meaning not proven
- set_time: observed, meaning not proven: field:set_time.response.feature_flags_1: answered, meaning not proven
- set_time: observed, meaning not proven: field:set_time.response.new_sleep_protocol: answered, meaning not proven
- set_time: observed, meaning not proven: field:set_time.response.feature_flags_4: answered, meaning not proven
- set_time: note. local wall-clock time was sent; the spec's time-zone question stays unknown
- realtime_heart_rate: observed, meaning not proven: field:realtime_start.response.error_code
- realtime_heart_rate: observed, meaning not proven: field:realtime_start.response.value
- realtime_heart_rate: note. realtime_keepalive sent every 10 s (the period is not in the spec)
- steps: observed, meaning not proven: field:steps_history.request.reserved_5
- blink: skipped. no answer is expected, so the host cannot see whether the band acted; a person must watch or listen (use `moq1 device send`)
- reboot: skipped. drops the bluetooth link (and may power the band off); never sent by verify
- realtime_keepalive: skipped. no answer is expected, so the host cannot see whether the band acted; a person must watch or listen (use `moq1 device send`)
- heart_rate_history: note. command-level only: fields of this answer are not individually upgraded
- heart_rate_settings: note. command-level only: fields of this answer are not individually upgraded
- find_device: skipped. no answer is expected, so the host cannot see whether the band acted; a person must watch or listen (use `moq1 device send`)
- hrv_history: note. command-level only: fields of this answer are not individually upgraded
- sleep_history: note. command-level only: fields of this answer are not individually upgraded
- spo2_history: note. command-level only: fields of this answer are not individually upgraded
- touch_control: note. command-level only: fields of this answer are not individually upgraded
- device_support: note. command-level only: fields of this answer are not individually upgraded
- temperature_history: note. command-level only: fields of this answer are not individually upgraded

## evidence

### firmware_version (verified)

read 'twin-fw-0.1.0'

```
read   00002a26  74 77 69 6E 2D 66 77 2D 30 2E 31 2E 30  firmware_version response version=twin-fw-0.1.0
```

### hardware_version (verified)

read 'twin-hw-1'

```
read   00002a27  74 77 69 6E 2D 68 77 2D 31  hardware_version response version=twin-hw-1
```

### battery (verified)

battery 85%, charging=False

```
write  6e400002  03 00 00 00 00 00 00 00 00 00 00 00 00 00 00 03  battery request
notify 6e400003  03 55 00 00 00 00 00 00 00 00 00 00 00 00 00 58  battery response level=85 charging=False
```

### set_time (verified)

the band answered the time sync

```
write  6e400002  01 26 12 09 01 50 05 01 00 00 00 00 00 00 00 99  set_time request year=26 month=12 day=9 hour=1 minute=50 second=5 language=english
notify 6e400003  01 01 00 00 02 00 00 00 00 00 00 00 00 00 20 24  set_time response supports_temperature=True feature_flags_1={supports_spo2} new_sleep_protocol=False feature_flags_4={supports_hrv}
```

### realtime_heart_rate (verified)

3 live readings within 30..220 bpm

```
write  6e400002  69 01 01 00 00 00 00 00 00 00 00 00 00 00 00 6B  realtime_start request data_type=heart_rate action=start
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
write  6e400002  6A 01 00 00 00 00 00 00 00 00 00 00 00 00 00 6B  realtime_stop request data_type=heart_rate
```

### realtime_stop (verified)

no live answer for 3 s after the stop

```
write  6e400002  6A 01 00 00 00 00 00 00 00 00 00 00 00 00 00 6B  realtime_stop request data_type=heart_rate
```

### steps (verified)

the band reported no step data for today

```
write  6e400002  43 00 0F 00 5F 01 00 00 00 00 00 00 00 00 00 B2  steps_history request day_offset=0 reserved_2=15 first_slot=0 last_slot=95 reserved_5=1
notify 6e400003  43 FF 00 00 00 00 00 00 00 00 00 00 00 00 00 42  steps_history no_data
```

### heart_rate_history (verified)

sent the spec's example request; the answer decodes

```
write  6e400002  15 80 48 17 6B 00 00 00 00 00 00 00 00 00 00 5F  heart_rate_history request day_start=1796688000
notify 6e400003  15 00 18 05 00 00 00 00 00 00 00 00 00 00 00 32  heart_rate_history header packet_count=24 interval=5
notify 6e400003  15 01 80 48 17 6B 36 3D 30 3C 47 3E 45 4A 44 97  heart_rate_history first_values packet_index=1 timestamp=1796688000 values=[9 items]
notify 6e400003  15 02 40 40 3C 49 44 47 36 39 32 39 3D 34 00 F2  heart_rate_history values packet_index=2 values=[13 items]
notify 6e400003  15 03 31 36 42 4A 48 40 00 33 45 42 33 3C 3F FB  heart_rate_history values packet_index=3 values=[13 items]
notify 6e400003  15 04 00 3C 30 4B 42 3A 38 4A 41 4C 41 41 47 24  heart_rate_history values packet_index=4 values=[13 items]
notify 6e400003  15 05 34 41 48 40 3B 33 4B 48 4C 42 33 3D 4B 61  heart_rate_history values packet_index=5 values=[13 items]
notify 6e400003  15 06 34 3A 42 3C 41 32 3B 42 33 38 31 30 30 F3  heart_rate_history values packet_index=6 values=[13 items]
notify 6e400003  15 07 33 49 37 42 33 45 47 3D 3C 41 51 5E 4B 84  heart_rate_history values packet_index=7 values=[13 items]
notify 6e400003  15 08 52 00 00 51 52 52 4A 5B 4B 61 64 5E 53 CA  heart_rate_history values packet_index=8 values=[13 items]
notify 6e400003  15 09 59 4E 4A 4A 56 5A 4F 51 4D 63 51 4B 5A 4F  heart_rate_history values packet_index=9 values=[13 items]
notify 6e400003  15 0A 4A 48 54 59 5F 5C 00 53 63 4B 61 58 4D 20  heart_rate_history values packet_index=10 values=[13 items]
notify 6e400003  15 0B 4C 62 51 58 5B 64 59 49 62 61 59 5F 4E A1  heart_rate_history values packet_index=11 values=[13 items]
notify 6e400003  15 0C 55 49 5D 60 56 59 56 56 00 4D 48 55 48 09  heart_rate_history values packet_index=12 values=[13 items]
notify 6e400003  15 0D 53 5A 50 50 54 4A 48 52 5C 5D 4F 57 4F 55  heart_rate_history values packet_index=13 values=[13 items]
notify 6e400003  15 0E 52 5F 50 4F 4A 5C 4D 61 51 51 53 5E 5B 75  heart_rate_history values packet_index=14 values=[13 items]
notify 6e400003  15 0F 4B 58 4D 55 5A 61 5D 5C 58 59 49 4A 5C 7D  heart_rate_history values packet_index=15 values=[13 items]
notify 6e400003  15 10 5F 4C 5B 5D 4A 4F 54 64 4D 56 57 4B 59 77  heart_rate_history values packet_index=16 values=[13 items]
notify 6e400003  15 11 4B 50 5F 4E 5A 00 5B 50 51 4E 5A 62 61 2F  heart_rate_history values packet_index=17 values=[13 items]
notify 6e400003  15 12 63 59 55 60 64 51 64 4B 48 5D 5C 58 61 B6  heart_rate_history values packet_index=18 values=[13 items]
notify 6e400003  15 13 58 60 48 5E 51 52 5D 4B 54 59 00 5B 5F 38  heart_rate_history values packet_index=19 values=[13 items]
notify 6e400003  15 14 58 56 58 5F 51 56 58 58 00 55 52 5A 5E 44  heart_rate_history values packet_index=20 values=[13 items]
notify 6e400003  15 15 5F 5F 5C 48 5C 60 61 4D 62 48 50 55 59 9E  heart_rate_history values packet_index=21 values=[13 items]
notify 6e400003  15 16 56 57 58 58 5A 53 56 00 4D 54 50 4E 4F 19  heart_rate_history values packet_index=22 values=[13 items]
notify 6e400003  15 17 50 5E 58 56 5F 51 00 00 00 00 00 00 00 38  heart_rate_history values packet_index=23 values=[13 items]
```

### heart_rate_settings (verified)

sent the spec's example request; the answer decodes

```
write  6e400002  16 01 00 00 00 00 00 00 00 00 00 00 00 00 00 17  heart_rate_settings request action=read enabled=unused interval=0
notify 6e400003  16 01 01 3C 00 00 00 00 00 00 00 00 00 00 00 54  heart_rate_settings response action=1 enabled=on interval=60
```

### hrv_history (verified)

sent the spec's example request; the answer decodes

```
write  6e400002  39 00 00 00 00 00 00 00 00 00 00 00 00 00 00 39  hrv_history request day_offset=0
notify 6e400003  39 00 05 1E 00 00 00 00 00 00 00 00 00 00 00 5C  hrv_history header total_size=5 interval=30
notify 6e400003  39 01 00 49 2C 4E 00 00 00 00 00 00 00 00 00 FD  hrv_history first_values packet_index=1 days_ago=0 values=[12 items]
notify 6e400003  39 02 00 00 00 00 00 00 00 00 00 00 00 00 00 3B  hrv_history values packet_index=2 values=[13 items]
notify 6e400003  39 03 00 00 00 00 00 00 00 00 00 00 00 00 00 3C  hrv_history values packet_index=3 values=[13 items]
notify 6e400003  39 04 00 00 00 00 00 00 00 00 00 00 00 00 00 3D  hrv_history values packet_index=4 values=[13 items]
```

### sleep_history (verified)

sent the spec's example request; the answer decodes

```
write  de5bf72a  BC 27 01 00 FF 00 FF  sleep_history request payload=255
notify de5bf729  BC 27 B7 00 7D 1D 06 01 20 61 05 94 01 02 1C 03 24 02 2E 04  buffered: 20 byte(s) of a longer big_data message
notify de5bf729  34 02 16 03 1C 02 14 04 11 02 0F 03 42 02 0F 04 45 02 2D 05  buffered: 40 byte(s) of a longer big_data message
notify de5bf729  08 02 1A 3D 05 52 01 02 20 03 3B 02 27 04 42 02 1B 03 2E 02  buffered: 60 byte(s) of a longer big_data message
notify de5bf729  43 04 20 02 26 03 18 05 07 03 1A 6A 05 A0 01 02 24 03 2D 02  buffered: 80 byte(s) of a longer big_data message
notify de5bf729  33 04 2D 02 3B 03 23 02 30 04 41 02 19 03 33 05 0A 04 1A 6D  buffered: 100 byte(s) of a longer big_data message
notify de5bf729  05 8E 01 02 1C 03 25 02 1F 04 31 02 27 03 46 02 28 04 30 02  buffered: 120 byte(s) of a longer big_data message
notify de5bf729  30 03 31 05 0A 05 1E 29 05 5A 01 02 26 03 2F 02 22 04 0F 02  buffered: 140 byte(s) of a longer big_data message
notify de5bf729  3D 03 27 02 24 04 15 02 1F 03 19 02 35 04 3B 05 06 06 1E 55  buffered: 160 byte(s) of a longer big_data message
notify de5bf729  05 88 01 02 28 03 23 02 22 04 11 02 22 03 42 02 2B 04 11 02  buffered: 180 byte(s) of a longer big_data message
notify de5bf729  25 03 21 02 32 04 37 05 06  sleep_history response day_count=6 days=[6 items]
```

### spo2_history (verified)

sent the spec's example request; the answer decodes

```
write  de5bf72a  BC 2A 01 00 FF 00 FF  spo2_history request payload=255
notify de5bf729  BC 2A 57 01 19 69 00 61 63 00 00 00 00 00 00 00 00 00 00 00  buffered: 20 byte(s) of a longer big_data message
notify de5bf729  00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00  buffered: 40 byte(s) of a longer big_data message
notify de5bf729  00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 01 5F 60 5F 62  buffered: 60 byte(s) of a longer big_data message
notify de5bf729  61 63 60 62 5F 60 5F 62 60 61 5E 5F 61 63 61 62 5F 60 5E 61  buffered: 80 byte(s) of a longer big_data message
notify de5bf729  5E 5F 5E 60 61 63 60 61 5F 60 5F 61 5F 61 61 63 5F 60 5F 61  buffered: 100 byte(s) of a longer big_data message
notify de5bf729  61 64 61 62 02 61 62 5F 61 5F 60 5F 60 61 64 5E 61 5F 61 5F  buffered: 120 byte(s) of a longer big_data message
notify de5bf729  60 5F 62 5E 5F 61 63 5E 61 5E 60 5E 61 5E 61 61 62 5F 60 5E  buffered: 140 byte(s) of a longer big_data message
notify de5bf729  60 61 63 61 62 5F 62 60 63 61 64 61 64 03 60 61 60 62 60 62  buffered: 160 byte(s) of a longer big_data message
notify de5bf729  61 63 5E 60 5F 62 60 61 5E 60 61 64 5F 61 60 63 61 64 60 63  buffered: 180 byte(s) of a longer big_data message
notify de5bf729  60 63 5F 61 5F 61 5E 60 60 63 5F 61 61 62 61 64 5F 60 5F 60  buffered: 200 byte(s) of a longer big_data message
notify de5bf729  5E 5F 04 60 62 60 62 60 62 5E 5F 5E 61 61 62 5F 60 60 62 60  buffered: 220 byte(s) of a longer big_data message
notify de5bf729  61 5F 62 5E 5F 5E 5F 5F 62 5E 60 5E 61 5F 61 5F 62 5E 5F 5F  buffered: 240 byte(s) of a longer big_data message
notify de5bf729  60 5E 5F 60 63 5E 61 60 61 61 62 05 5E 60 60 62 5E 5F 60 62  buffered: 260 byte(s) of a longer big_data message
notify de5bf729  61 64 5F 62 5E 60 61 64 5F 60 61 62 61 64 61 62 60 61 60 61  buffered: 280 byte(s) of a longer big_data message
notify de5bf729  60 61 5F 62 60 62 61 63 5E 60 5E 60 5F 61 5F 60 5E 61 61 64  buffered: 300 byte(s) of a longer big_data message
notify de5bf729  06 60 63 5F 62 60 61 5F 60 60 63 5F 61 5E 61 61 63 5F 60 5E  buffered: 320 byte(s) of a longer big_data message
notify de5bf729  5F 5F 61 61 62 60 63 61 63 5E 60 5F 60 61 63 60 63 61 64 5E  buffered: 340 byte(s) of a longer big_data message
notify de5bf729  61 5F 60 5F 62 61 63 5E 5F  spo2_history response blocks=[7 items]
```

### touch_control (verified)

sent the spec's example request; the answer decodes

```
write  6e400002  3B 01 01 00 00 00 00 00 00 00 00 00 00 00 00 3D  touch_control request action=read mode=gesture app_type=off strength=0
notify 6e400003  3B 00 00 05 05 00 00 00 00 00 00 00 00 00 00 45  touch_control response reserved_1=0 reserved_2=0 app_type=camera strength=5
```

### device_support (verified)

sent the spec's example request; the answer decodes

```
write  6e400002  3C 00 00 00 00 00 00 00 00 00 00 00 00 00 00 3C  device_support request
notify 6e400003  3C 00 81 3F 00 00 00 00 84 00 00 00 00 00 00 80  device_support response control_flags={gesture,touch} app_flags={camera,ebook,game,music,phone_call,video} interval_flags={interval_spo2,interval_temperature}
```

### temperature_history (verified)

sent the spec's example request; the answer decodes

```
write  de5bf72a  BC 25 01 00 3E 81 02  temperature_history request day_offset=2
notify de5bf729  BC 25 32 00 BA E7 02 1E 0D 0D 11 0B 0F 15 10 12 14 14 0F 0C  buffered: 20 byte(s) of a longer big_data message
notify de5bf729  0C 0D 0E 0B 0C 0B 11 0E 0F 13 10 0C 0E 13 0B 10 10 81 15 12  buffered: 40 byte(s) of a longer big_data message
notify de5bf729  0F 13 13 0D 15 13 12 10 0B 81 0E 15 14 15 0D 0D  temperature_history response day_index=2 interval=30 samples=b'\r\r\x11\x0b\x0f\x15\x10\x12\x14\x14\x0f\x0c\x0c\r\x0e\x0b\x0c\x0b\x11\x0e\x0f\x13\x10\x0c\x0e\x13\x0b\x10\x10\x81\x15\x12\x0f\x13\x13\r\x15\x13\x12\x10\x0b\x81\x0e\x15\x14\x15\r\r'
```

### probe: blink_byte (simulated)

```
write  6e400002  10 00 00 00 00 00 00 00 00 00 00 00 00 00 00 10  blink request
write  6e400002  0F 00 00 00 00 00 00 00 00 00 00 00 00 00 00 0F  request not decoded: unknown command byte 0x0f
```

### probe: hrv_unit (simulated)

```
write  6e400002  39 00 00 00 00 00 00 00 00 00 00 00 00 00 00 39  hrv_history request day_offset=0
notify 6e400003  39 00 05 1E 00 00 00 00 00 00 00 00 00 00 00 5C  hrv_history header total_size=5 interval=30
notify 6e400003  39 01 00 49 2C 4E 00 00 00 00 00 00 00 00 00 FD  hrv_history first_values packet_index=1 days_ago=0 values=[12 items]
notify 6e400003  39 02 00 00 00 00 00 00 00 00 00 00 00 00 00 3B  hrv_history values packet_index=2 values=[13 items]
notify 6e400003  39 03 00 00 00 00 00 00 00 00 00 00 00 00 00 3C  hrv_history values packet_index=3 values=[13 items]
notify 6e400003  39 04 00 00 00 00 00 00 00 00 00 00 00 00 00 3D  hrv_history values packet_index=4 values=[13 items]
```

### probe: spo2_order (simulated)

```
write  de5bf72a  BC 2A 01 00 FF 00 FF  spo2_history request payload=255
notify de5bf729  BC 2A 57 01 19 69 00 61 63 00 00 00 00 00 00 00 00 00 00 00  buffered: 20 byte(s) of a longer big_data message
notify de5bf729  00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 00  buffered: 40 byte(s) of a longer big_data message
notify de5bf729  00 00 00 00 00 00 00 00 00 00 00 00 00 00 00 01 5F 60 5F 62  buffered: 60 byte(s) of a longer big_data message
notify de5bf729  61 63 60 62 5F 60 5F 62 60 61 5E 5F 61 63 61 62 5F 60 5E 61  buffered: 80 byte(s) of a longer big_data message
notify de5bf729  5E 5F 5E 60 61 63 60 61 5F 60 5F 61 5F 61 61 63 5F 60 5F 61  buffered: 100 byte(s) of a longer big_data message
notify de5bf729  61 64 61 62 02 61 62 5F 61 5F 60 5F 60 61 64 5E 61 5F 61 5F  buffered: 120 byte(s) of a longer big_data message
notify de5bf729  60 5F 62 5E 5F 61 63 5E 61 5E 60 5E 61 5E 61 61 62 5F 60 5E  buffered: 140 byte(s) of a longer big_data message
notify de5bf729  60 61 63 61 62 5F 62 60 63 61 64 61 64 03 60 61 60 62 60 62  buffered: 160 byte(s) of a longer big_data message
notify de5bf729  61 63 5E 60 5F 62 60 61 5E 60 61 64 5F 61 60 63 61 64 60 63  buffered: 180 byte(s) of a longer big_data message
notify de5bf729  60 63 5F 61 5F 61 5E 60 60 63 5F 61 61 62 61 64 5F 60 5F 60  buffered: 200 byte(s) of a longer big_data message
notify de5bf729  5E 5F 04 60 62 60 62 60 62 5E 5F 5E 61 61 62 5F 60 60 62 60  buffered: 220 byte(s) of a longer big_data message
notify de5bf729  61 5F 62 5E 5F 5E 5F 5F 62 5E 60 5E 61 5F 61 5F 62 5E 5F 5F  buffered: 240 byte(s) of a longer big_data message
notify de5bf729  60 5E 5F 60 63 5E 61 60 61 61 62 05 5E 60 60 62 5E 5F 60 62  buffered: 260 byte(s) of a longer big_data message
notify de5bf729  61 64 5F 62 5E 60 61 64 5F 60 61 62 61 64 61 62 60 61 60 61  buffered: 280 byte(s) of a longer big_data message
notify de5bf729  60 61 5F 62 60 62 61 63 5E 60 5E 60 5F 61 5F 60 5E 61 61 64  buffered: 300 byte(s) of a longer big_data message
notify de5bf729  06 60 63 5F 62 60 61 5F 60 60 63 5F 61 5E 61 61 63 5F 60 5E  buffered: 320 byte(s) of a longer big_data message
notify de5bf729  5F 5F 61 61 62 60 63 61 63 5E 60 5F 60 61 63 60 63 61 64 5E  buffered: 340 byte(s) of a longer big_data message
notify de5bf729  61 5F 60 5F 62 61 63 5E 5F  spo2_history response blocks=[7 items]
```

### probe: calories_scale (simulated)

```
write  6e400002  43 00 0F 00 5F 01 00 00 00 00 00 00 00 00 00 B2  steps_history request day_offset=0 reserved_2=15 first_slot=0 last_slot=95 reserved_5=1
notify 6e400003  43 FF 00 00 00 00 00 00 00 00 00 00 00 00 00 42  steps_history no_data
```

### probe: steps_reserved_byte (simulated)

```
write  6e400002  43 00 0F 00 5F 01 00 00 00 00 00 00 00 00 00 B2  steps_history request day_offset=0 reserved_2=15 first_slot=0 last_slot=95 reserved_5=1
notify 6e400003  43 FF 00 00 00 00 00 00 00 00 00 00 00 00 00 42  steps_history no_data
write  6e400002  43 00 0F 00 5F 00 00 00 00 00 00 00 00 00 00 B1  steps_history request day_offset=0 reserved_2=15 first_slot=0 last_slot=95 reserved_5=0
notify 6e400003  43 FF 00 00 00 00 00 00 00 00 00 00 00 00 00 42  steps_history no_data
```

### probe: realtime_error_codes (simulated)

```
write  6e400002  69 01 01 00 00 00 00 00 00 00 00 00 00 00 00 6B  realtime_start request data_type=heart_rate action=start
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
write  6e400002  6A 01 00 00 00 00 00 00 00 00 00 00 00 00 00 6B  realtime_stop request data_type=heart_rate
```

### probe: keepalive_response (simulated)

```
write  6e400002  1E 03 00 00 00 00 00 00 00 00 00 00 00 00 00 21  realtime_keepalive request mode=3
write  6e400002  69 01 01 00 00 00 00 00 00 00 00 00 00 00 00 6B  realtime_start request data_type=heart_rate action=start
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
write  6e400002  1E 03 00 00 00 00 00 00 00 00 00 00 00 00 00 21  realtime_keepalive request mode=3
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
notify 6e400003  69 01 00 48 00 00 00 00 00 00 00 00 00 00 00 B2  realtime_start response data_type=heart_rate error_code=ok value=72
write  6e400002  6A 01 00 00 00 00 00 00 00 00 00 00 00 00 00 6B  realtime_stop request data_type=heart_rate
```

### probe: error_flag (simulated)

```
write  6e400002  43 1E 0F 00 5F 01 00 00 00 00 00 00 00 00 00 D0  steps_history request day_offset=30 reserved_2=15 first_slot=0 last_slot=95 reserved_5=1
notify 6e400003  43 FF 00 00 00 00 00 00 00 00 00 00 00 00 00 42  steps_history no_data
```
