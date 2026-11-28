/** Ambang batas kualitas proses fermentasi kopi (referensi, mudah disesuaikan). */

export type MetricKind = 'tmp' | 'ph' | 'etoh'
export type ThresholdLevel = 'ok' | 'warn' | 'danger'

export interface ThresholdResult {
  level: ThresholdLevel
  label: string
}

export const THRESHOLDS: Record<
  MetricKind,
  {
    ok: [number, number]
    warn: [number, number]
    danger: [number, number]
    unit: string
  }
> = {
  tmp: {
    ok: [18, 28],
    warn: [15, 32],
    danger: [-Infinity, Infinity],
    unit: '°C',
  },
  ph: {
    ok: [3.8, 5.5],
    warn: [3.5, 6.0],
    danger: [-Infinity, Infinity],
    unit: 'pH',
  },
  etoh: {
    ok: [0, 300],
    warn: [0, 500],
    danger: [-Infinity, Infinity],
    unit: 'ppm',
  },
}

const LEVEL_LABEL: Record<ThresholdLevel, string> = {
  ok: 'Normal',
  warn: 'Waspada',
  danger: 'Kritis',
}

export function evaluateThreshold(metric: MetricKind, value: number): ThresholdResult {
  const t = THRESHOLDS[metric]
  if (value < t.ok[0] || value > t.ok[1]) {
    if (value < t.warn[0] || value > t.warn[1]) {
      return { level: 'danger', label: LEVEL_LABEL.danger }
    }
    return { level: 'warn', label: LEVEL_LABEL.warn }
  }
  return { level: 'ok', label: LEVEL_LABEL.ok }
}
