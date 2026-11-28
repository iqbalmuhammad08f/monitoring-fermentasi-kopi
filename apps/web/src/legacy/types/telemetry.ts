/**
 * Kontrak data telemetri — persis mengikuti payload JSON perangkat ESP32:
 *
 * ```json
 * {
 *   "dev_id": "FERM_1",
 *   "ts": 1696000000,
 *   "tmp": 28.5,
 *   "ph": 4.10,
 *   "etoh": 150.5,
 *   "state": "IDLE"
 * }
 * ```
 */

export type DeviceState = 'IDLE' | 'EXHAUST' | 'STABILIZING' | 'ACQUIRING'

export interface TelemetrySample {
  dev_id: string
  /** Timestamp unix epoch dalam detik. */
  ts: number
  /** Suhu (°C). */
  tmp: number
  /** Derajat keasaman (pH). */
  ph: number
  /** Konsentrasi uap etanol (ppm). */
  etoh: number
  /** State mesin perangkat saat pengiriman. */
  state: DeviceState
}

/** Status koneksi data dari sudut pandang aplikasi. */
export type ConnectionStatus = 'connecting' | 'live' | 'mock' | 'offline' | 'error'

/** Status koneksi mentah dari TelemetrySource. */
export type SourceStatus = 'connected' | 'disconnected' | 'error'

const VALID_STATES: readonly DeviceState[] = ['IDLE', 'EXHAUST', 'STABILIZING', 'ACQUIRING']

/** Memetakan string `state` dari payload perangkat ke union DeviceState. */
export function toDeviceState(raw: unknown): DeviceState {
  if (typeof raw !== 'string') return 'IDLE'
  const normalized = raw.trim().toUpperCase()
  switch (normalized) {
    case 'EXHAUST':
      return 'EXHAUST'
    case 'STABILIZING':
    case 'STABILISASI':
    case 'STABILISATION':
      return 'STABILIZING'
    case 'ACQUIRING':
    case 'AKUISISI':
    case 'ACQUISITION':
      return 'ACQUIRING'
    default:
      return 'IDLE'
  }
}

/** Type guard untuk memvalidasi payload MQTT / respons REST API. */
export function isTelemetrySample(value: unknown): value is TelemetrySample {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Record<string, unknown>
  return (
    typeof v.dev_id === 'string' &&
    typeof v.ts === 'number' &&
    Number.isFinite(v.ts) &&
    typeof v.tmp === 'number' &&
    Number.isFinite(v.tmp) &&
    typeof v.ph === 'number' &&
    Number.isFinite(v.ph) &&
    typeof v.etoh === 'number' &&
    Number.isFinite(v.etoh) &&
    (v.state === undefined || typeof v.state === 'string')
  )
}

/**
 * Memparsing payload mentah menjadi TelemetrySample.
 * Mengembalikan null bila payload tidak valid (sampel korup diabaikan, tidak crash).
 */
export function parseTelemetrySample(raw: unknown): TelemetrySample | null {
  if (!isTelemetrySample(raw)) return null
  return {
    dev_id: raw.dev_id,
    ts: Math.floor(raw.ts),
    tmp: raw.tmp,
    ph: raw.ph,
    etoh: raw.etoh,
    state: toDeviceState(raw.state),
  }
}

export const DEVICE_STATES: readonly DeviceState[] = VALID_STATES
