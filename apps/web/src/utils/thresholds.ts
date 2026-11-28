import type { DeviceConfig, SensorValues, Thresholds } from '../types/api'

/**
 * Ambang batas BERASAL DARI CONFIG BACKEND, bukan konstanta lokal.
 *
 * Frontend hanya memutuskan bagaimana menampilkannya (warna/label). Nilai
 * angkanya milik alat: kalau pengguna mengubah ambang lewat panel pengaturan,
 * sorotan kartu harus ikut berubah tanpa deploy ulang frontend.
 */

export type SensorKey = keyof SensorValues
export type ThresholdLevel = 'ok' | 'warn' | 'danger'

export interface SensorMeta {
  key: SensorKey
  label: string
  short: string
  unit: string
  /** Jumlah desimal untuk tampilan. */
  digits: number
  /** Kunci ambang di `config.thresholds`; null = tidak punya batas bawah/atas. */
  minKey: keyof Thresholds | null
  maxKey: keyof Thresholds | null
  /** Warna garis grafik (hex, sejalan dengan token index.css). */
  color: string
}

export const SENSORS: readonly SensorMeta[] = [
  {
    key: 'suhu_must_c',
    label: 'Suhu Must',
    short: 'MUST',
    unit: '°C',
    digits: 1,
    minKey: 'suhu_must_min',
    maxKey: 'suhu_must_max',
    color: '#7fa7c9',
  },
  {
    key: 'suhu_udara_c',
    label: 'Suhu Udara',
    short: 'UDARA',
    unit: '°C',
    digits: 1,
    minKey: 'suhu_udara_min',
    maxKey: 'suhu_udara_max',
    color: '#4cbb79',
  },
  {
    key: 'kelembaban_pct',
    label: 'Kelembaban',
    short: 'RH',
    unit: '%',
    digits: 1,
    minKey: 'kelembaban_min',
    maxKey: 'kelembaban_max',
    color: '#a4b9d0',
  },
  {
    key: 'ph',
    label: 'pH',
    short: 'PH',
    unit: 'pH',
    digits: 2,
    minKey: 'ph_min',
    maxKey: 'ph_max',
    color: '#e0a175',
  },
  {
    key: 'ethanol_mg_l',
    label: 'Alkohol (estimasi)',
    short: 'ALKOHOL',
    unit: 'mg/L',
    digits: 2,
    // Alkohol hanya punya batas atas (badge "tinggi"). Batas bawah 0 tidak
    // informatif, jadi tidak disorot.
    minKey: null,
    maxKey: 'ethanol_high',
    color: '#c97b4a',
  },
]

export interface ThresholdResult {
  level: ThresholdLevel
  /** Teks singkat untuk badge kartu, mis. "di luar ambang". */
  label: string
}

/**
 * `warn` = di luar ambang (kuning). `danger` = melewati ambang tinggi alkohol
 * atau nilai pH/RH jauh di luar (merah). Ini sorotan, BUKAN alarm (PRD §3.2).
 */
export function evaluateThreshold(
  key: SensorKey,
  value: number | null,
  thresholds: Thresholds | undefined,
): ThresholdResult {
  if (value === null || !thresholds) return { level: 'ok', label: '—' }
  const meta = SENSORS.find((s) => s.key === key)
  if (!meta) return { level: 'ok', label: '—' }

  const min = meta.minKey ? thresholds[meta.minKey] : null
  const max = meta.maxKey ? thresholds[meta.maxKey] : null
  if ((min === null || typeof min !== 'number') && (max === null || typeof max !== 'number')) {
    return { level: 'ok', label: 'ok' }
  }

  const belowMin = typeof min === 'number' && value < min
  const aboveMax = typeof max === 'number' && value > max
  if (!belowMin && !aboveMax) return { level: 'ok', label: 'ok' }

  // Ambang alkohol adalah ambang "tinggi": melewatinya tetap sorotan warn
  // karena ini estimasi sensor, bukan keputusan katup.
  if (key === 'ethanol_mg_l') return { level: 'warn', label: 'di atas ambang' }

  // Jauh di luar ambang (>25% rentang di luar batas) = danger.
  const span = typeof min === 'number' && typeof max === 'number' ? max - min : null
  if (span && span > 0) {
    const excess = belowMin ? (min as number) - value : value - (max as number)
    if (excess > span * 0.25) return { level: 'danger', label: 'jauh di luar ambang' }
  }
  return { level: 'warn', label: belowMin ? 'di bawah ambang' : 'di atas ambang' }
}

/** Rentang ambang untuk garis referensi di grafik. */
export function thresholdRange(
  key: SensorKey,
  config: DeviceConfig | null,
): { min: number | null; max: number | null } {
  const meta = SENSORS.find((s) => s.key === key)
  if (!meta || !config) return { min: null, max: null }
  return {
    min: meta.minKey ? config.thresholds[meta.minKey] : null,
    max: meta.maxKey ? config.thresholds[meta.maxKey] : null,
  }
}
