import type { DeviceConfig, ReadingPoint } from '../types/api'
import { formatNumber } from '../utils/format'
import { evaluateThreshold, SENSORS, type SensorKey, type ThresholdLevel } from '../utils/thresholds'
import { Led } from './ui/Led'

interface ParamRow {
  key: SensorKey
  label: string
  unit: string
  digits: number
  min: number
  max: number
  avg: number
  delta: number | null
  last: number | null
}

const LEVEL_TEXT: Record<ThresholdLevel, string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
}

function stats(points: ReadingPoint[], key: SensorKey): Omit<ParamRow, 'key' | 'label' | 'unit' | 'digits'> {
  let min = Infinity
  let max = -Infinity
  let sum = 0
  let count = 0
  let last: number | null = null
  let prev: number | null = null

  for (const point of points) {
    const value = point.sensors[key]
    if (value === null) continue
    if (value < min) min = value
    if (value > max) max = value
    sum += value
    count += 1
    prev = last
    last = value
  }

  return {
    min: count > 0 ? min : 0,
    max: count > 0 ? max : 0,
    avg: count > 0 ? sum / count : 0,
    delta: last !== null && prev !== null ? last - prev : null,
    last,
  }
}

/**
 * Strip parameter (PRD §7.2 "strip status"): min/max/avg lima metrik + status.
 * Menyatu di bawah grafik, bukan kartu besar-besar.
 */
export function ParameterStrip({
  history,
  config,
}: {
  history: ReadingPoint[]
  config: DeviceConfig | null
}) {
  const rows: ParamRow[] = SENSORS.map((meta) => ({
    key: meta.key,
    label: meta.label,
    unit: meta.unit,
    digits: meta.digits,
    ...stats(history, meta.key),
  }))

  return (
    <section className="border-t border-line">
      <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
        <h2 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
          Statistik Rentang
        </h2>
        <span className="font-mono text-[9px] uppercase tracking-wider text-faint">
          N = {history.length} TITIK
        </span>
      </div>

      <div className="scrollbar-slim overflow-x-auto">
        <table className="w-full min-w-[560px] text-left font-mono">
          <thead>
            <tr className="border-b border-line text-[9px] uppercase tracking-wider text-faint">
              <th scope="col" className="px-3 py-1.5 font-medium">Parameter</th>
              <th scope="col" className="px-2 py-1.5 font-medium">Satuan</th>
              <th scope="col" className="px-2 py-1.5 font-medium">Terakhir</th>
              <th scope="col" className="px-2 py-1.5 font-medium">Min</th>
              <th scope="col" className="px-2 py-1.5 font-medium">Max</th>
              <th scope="col" className="px-2 py-1.5 font-medium">Rata-rata</th>
              <th scope="col" className="px-2 py-1.5 font-medium">Δ</th>
              <th scope="col" className="px-3 py-1.5 font-medium">Status</th>
            </tr>
          </thead>
          <tbody className="text-[11px] tabular-nums">
            {rows.map((row) => {
              const threshold = evaluateThreshold(row.key, row.last, config?.thresholds)
              return (
                <tr key={row.key} className="border-b border-line last:border-b-0">
                  <td className="px-3 py-1.5 font-medium text-ink">{row.label}</td>
                  <td className="px-2 py-1.5 text-faint">{row.unit}</td>
                  <td className="px-2 py-1.5 font-semibold text-ink">{formatNumber(row.last, row.digits)}</td>
                  <td className="px-2 py-1.5 text-dim">{formatNumber(row.min, row.digits)}</td>
                  <td className="px-2 py-1.5 text-dim">{formatNumber(row.max, row.digits)}</td>
                  <td className="px-2 py-1.5 text-dim">{formatNumber(row.avg, row.digits)}</td>
                  <td className="px-2 py-1.5 text-ink/80">
                    {row.delta === null
                      ? '—'
                      : `${row.delta > 0 ? '+' : ''}${formatNumber(row.delta, row.digits)}`}
                  </td>
                  <td className="px-3 py-1.5">
                    <span className={`inline-flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-wider ${LEVEL_TEXT[threshold.level]}`}>
                      <Led color={threshold.level === 'ok' ? 'ok' : threshold.level} />
                      {threshold.level === 'ok' ? 'dalam ambang' : threshold.label}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}
