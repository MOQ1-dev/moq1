// The spec names (not bytes) this app relies on. Command, packet-kind and field names are part of
// the spec, so they are shared with every device on the platform; the bytes behind them never
// appear in this app. If a device lacks one of these, the matching capability is unavailable and
// the feature module is hidden (see src/modules/registry.ts).

export const CMD = {
  setTime: "set_time",
  battery: "battery",
  firmware: "firmware_version",
  hardware: "hardware_version",
  realtimeStart: "realtime_start",
  realtimeStop: "realtime_stop",
  realtimeKeepalive: "realtime_keepalive",
  sleepHistory: "sleep_history",
  stepsHistory: "steps_history",
  heartRateHistory: "heart_rate_history",
  hrvHistory: "hrv_history",
  spo2History: "spo2_history",
  temperatureHistory: "temperature_history",
  report: "device_report",
} as const;

/** Packet kinds of the device report notification. */
export const REPORT = { battery: "battery", liveActivity: "live_activity" } as const;

/** The `action` field of the settings commands and its values (heart_rate_settings, spo2_settings, ...). */
export const SETTINGS = { actionField: "action", read: "read", write: "write" } as const;

/** Values of the live-measurement `data_type` field. */
export const MEASURE = { heartRate: "heart_rate", spo2: "spo2", hrv: "hrv" } as const;
export type Measurement = (typeof MEASURE)[keyof typeof MEASURE];

/** Values of the live-measurement `action` field. */
export const ACTION = { start: "start", stop: "stop" } as const;

/** Values of the live-measurement `error_code` field. */
export const LIVE_ERROR = { ok: "ok", notWorn: "not_worn" } as const;

/** Sleep stage names the spec gives (stage 1 has no name in the spec and arrives as a number). */
export const STAGE = { light: "light", deep: "deep", rem: "rem", awake: "awake" } as const;
