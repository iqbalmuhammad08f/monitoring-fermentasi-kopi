/**
 * Tipe kontrak backend (PRD §12).
 *
 * Sumber kebenaran bentuk payload adalah:
 * - `apps/api/src/modules/readings/readings.mapper.ts` (ReadingPoint)
 * - `apps/api/src/common/config/default-config.ts` (DeviceConfig)
 * - `apps/api/src/modules/readings/readings-query.service.ts` (Overview)
 *
 * JANGAN memakai kontrak lama `{dev_id, ts, tmp, ph, etoh, state}` — itu milik
 * perangkat lain dan sudah dihapus (CONVENTIONS §10).
 */

export type ConfigStatus = 'pending' | 'applied' | 'rejected'
export type ValveState = 'open' | 'closed'
export type ValveMode = 'auto' | 'manual'
export type ValveAction = 'open' | 'close' | 'auto'
export type ReadingInterval = 'raw' | '1m' | '5m'

export interface SensorValues {
  suhu_must_c: number | null
  suhu_udara_c: number | null
  kelembaban_pct: number | null
  ph: number | null
  ethanol_mg_l: number | null
}

export interface RawValues {
  ph_v: number | null
  mq3_v: number | null
  aux_v0: number | null
  aux_v1: number | null
}

export interface ValveValues {
  state: string | null
  mode: string | null
}

export interface HealthValues {
  rssi: number | null
  uptime_s: number | null
  free_heap: number | null
  buffer_pending: number | null
}

/** Satu titik data live/histori. `null` berarti sensor tidak terbaca, bukan 0. */
export interface ReadingPoint {
  recorded_at: string
  received_at: string | null
  msg_id: string | null
  buffered: boolean | null
  time_synced: boolean | null
  seq: number | null
  /** Jumlah sampel mentah dalam bucket (1 untuk raw, >1 untuk downsampling). */
  samples: number
  sensors: SensorValues
  raw: RawValues
  valve: ValveValues
  health: HealthValues
}

export interface DeviceSummary {
  device_id: string
  name: string
  location: string
  firmware_version: string | null
  status: 'online' | 'offline'
  last_seen_at: string | null
  /** Selisih detik menurut server saat respons dibuat; null bila belum pernah. */
  stale_for_s: number | null
  online: boolean
}

export interface OverviewResponse {
  device: DeviceSummary
  reading: ReadingPoint | null
  config: {
    version: number
    status: ConfigStatus
    updated_at: string | null
    /** Config penuh (bentuk sama dengan payload `.../config`). */
    values: DeviceConfig
  }
  server_time: string
}

export interface ReadingsResponse {
  device_id: string
  from: string
  to: string
  interval: ReadingInterval
  bucket_seconds: number
  downsampled: boolean
  /** True bila bucket diperbesar otomatis agar ≤ 1.500 titik. */
  coarsened: boolean
  count: number
  data: ReadingPoint[]
}

export interface PhCalibration {
  v1: number | null
  ph1: number | null
  v2: number | null
  ph2: number | null
  /** Epoch detik UTC (integer), bukan ISO — lihat CONVENTIONS §10. */
  calibrated_at: number | null
}

export interface Mq3Calibration {
  r0_kohm: number | null
  rl_kohm: number
  vcc: number
  a: number
  b: number
  calibrated_at: number | null
  status: string
}

export interface Thresholds {
  suhu_must_min: number
  suhu_must_max: number
  suhu_udara_min: number
  suhu_udara_max: number
  kelembaban_min: number
  kelembaban_max: number
  ph_min: number
  ph_max: number
  ethanol_high: number
}

export interface FallbackPurge {
  enabled: boolean
  interval_s: number
  duration_s: number
}

export interface ValveConfig {
  mode: ValveMode
  open_threshold: number
  close_threshold: number
  open_confirm_samples: number
  close_confirm_samples: number
  max_open_s: number
  min_closed_s: number
  manual_override_max_min: number
  fallback_purge: FallbackPurge
}

export interface HardwareConfig {
  ads1115_vdd: number
  ads1115_gain: string
  i2c_level_shifter: boolean
  ph_divider_ratio: number
  mq3_divider_ratio: number
}

export interface DeviceConfig {
  schema: number
  version: number
  publish_interval_s: number
  heartbeat_s: number
  hardware: HardwareConfig
  calibration: { ph: PhCalibration; mq3: Mq3Calibration }
  thresholds: Thresholds
  valve: ValveConfig
}

export interface ConfigResponse {
  device_id: string
  version: number
  status: ConfigStatus
  updated_at: string | null
  config: DeviceConfig
}

export interface SaveConfigResult extends ConfigResponse {
  /** False bila broker belum siap; config tetap tersimpan dan akan di-retain. */
  published: boolean
}

/** Body `PUT /api/config` — parsial, hanya bagian yang diubah. */
export interface ConfigPatch {
  calibration?: {
    ph?: Partial<PhCalibration>
    mq3?: Partial<Mq3Calibration>
  }
  thresholds?: Partial<Thresholds>
  valve?: Partial<Omit<ValveConfig, 'fallback_purge'>> & {
    fallback_purge?: Partial<FallbackPurge>
  }
  publish_interval_s?: number
  heartbeat_s?: number
}

export interface ValveCommandResult {
  command_id: string
  device_id: string
  action: ValveAction
  type: string
  status: 'applied'
  valve_state: string | null
  issued_at: string
  resolved_at: string | null
}

// ---------------------------------------------------------------- WebSocket

export interface DeviceStatusEvent {
  device_id: string
  status: 'online' | 'offline'
  last_seen_at: string | null
}

export interface ValveChangedEvent {
  device_id: string
  from: string | null
  to: string | null
  reason: string | null
  at: string
  trigger_value?: number | null
}

export interface ConfigUpdatedEvent {
  device_id: string
  version: number
  status: ConfigStatus
  reason?: string | null
}

export interface CommandUpdatedEvent {
  command_id: string
  device_id: string
  action: ValveAction
  type: string
  status: 'sent' | 'applied' | 'rejected' | 'timeout'
  error: string | null
  valve_state: string | null
  issued_at: string
  resolved_at: string | null
}

/** Bentuk error konsisten backend (CONVENTIONS §4). */
export interface ApiErrorBody {
  error: {
    code: string
    message: string
    details: { field: string; issue: string }[]
  }
}
