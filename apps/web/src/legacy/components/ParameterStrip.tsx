import { useMemo } from 'react'
import type { TelemetrySample } from '../types/telemetry'
import { evaluateThreshold, type MetricKind, type ThresholdLevel } from '../utils/thresholds'
import { formatEtoh, formatPh, formatTemp } from '../utils/format'
import { Led, type LedColor } from './ui/Led'

const THRESHOLD_LED: Record<ThresholdLevel, LedColor> = {
  ok: 'ok',
  warn: 'warn',
  danger: 'danger',
}

const THRESHOLD_TEXT: Record<ThresholdLevel, string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
}

const PH_START = 5.5
const PH_TARGET = 4.0

function estimateStage(ph: number): { label: string; progress: number } {
  const progress = Math.min(100, Math.max(0, ((PH_START - ph) / (PH_START - PH_TARGET)) * 100))
  if (ph >= 5.2) return { label: 'AWAL', progress }
  if (ph >= 4.6) return { label: 'AKTIF', progress }
  if (ph >= 4.2) return { label: 'LANJUT', progress }
  return { label: 'STABIL', progress }
}

interface MetricRow {
  key: MetricKind
  label: string
  unit: string
  live: number
  min: number
  max: number
  avg: number
  delta: number
  format: (v: number) => string
}

/**
 * Parameter strip — tabel padat MIN/MAX/AVG yang menyatu langsung
 * di bawah grafik (bukan kartu terpisah).
 */
export function ParameterStrip({ samples }: { samples: TelemetrySample[] }) {
  const rows = useMemo<MetricRow[]>(() => {
    if (samples.length === 0) return []
    const latest = samples[samples.length - 1]
    const prev = samples.length > 1 ? samples[samples.length - 2] : null
    const stat = (pick: (s: TelemetrySample) => number) => {
      let min = Infinity
      let max = -Infinity
      let sum = 0
      for (const s of samples) {
        const v = pick(s)
        if (v < min) min = v
        if (v > max) max = v
        sum += v
      }
      return { min, max, avg: sum / samples.length }
    }
    const tmp = stat((s) => s.tmp)
    const ph = stat((s) => s.ph)
    const etoh = stat((s) => s.etoh)
    return [
      {
        key: 'tmp',
        label: 'SUHU',
        unit: '°C',
        live: latest.tmp,
        min: tmp.min,
        max: tmp.max,
        avg: tmp.avg,
        delta: prev ? latest.tmp - prev.tmp : 0,
        format: formatTemp,
      },
      {
        key: 'ph',
        label: 'PH',
        unit: 'pH',
        live: latest.ph,
        min: ph.min,
        max: ph.max,
        avg: ph.avg,
        delta: prev ? latest.ph - prev.ph : 0,
        format: formatPh,
      },
      {
        key: 'etoh',
        label: 'ETANOL',
        unit: 'ppm',
        live: latest.etoh,
        min: etoh.min,
        max: etoh.max,
        avg: etoh.avg,
        delta: prev ? latest.etoh - prev.etoh : 0,
        format: formatEtoh,
      },
    ]
  }, [samples])

  const stage = rows.length > 0 ? estimateStage(rows[1].live) : null

  return (
    <section className="border-t border-line">
      <div className="grid gap-px border-b border-line bg-line md:grid-cols-3">
        {rows.map((row) => {
          const threshold = evaluateThreshold(row.key, row.live)
          return (
            <article key={row.key} className="bg-surface px-3 py-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-[9px] font-semibold uppercase tracking-wider text-faint">
                    {row.label}
                  </p>
                  <p className="mt-1 font-mono text-[25px] font-semibold leading-none tracking-tight tabular-nums text-ink">
                    {row.format(row.live)}
                    <span className="ml-1 text-[10px] font-normal text-dim">{row.unit}</span>
                  </p>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${THRESHOLD_TEXT[threshold.level]}`}
                >
                  <Led color={THRESHOLD_LED[threshold.level]} />
                  {threshold.label}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-3 border-t border-line pt-2 font-mono text-[9px] uppercase tracking-wider">
                <div>
                  <dt className="text-faint">Min</dt>
                  <dd className="mt-0.5 tabular-nums text-dim">{row.format(row.min)}</dd>
                </div>
                <div className="border-l border-line pl-2">
                  <dt className="text-faint">Max</dt>
                  <dd className="mt-0.5 tabular-nums text-dim">{row.format(row.max)}</dd>
                </div>
                <div className="border-l border-line pl-2">
                  <dt className="text-faint">Avg</dt>
                  <dd className="mt-0.5 tabular-nums text-dim">{row.format(row.avg)}</dd>
                </div>
              </dl>
            </article>
          )
        })}
        {rows.length === 0 && (
          <div className="bg-surface px-3 py-5 font-mono text-[10px] uppercase tracking-wider text-dim md:col-span-3">
            Menunggu sampel sensor
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-b border-line px-3 py-1.5">
        <h2 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
          Parameter Sesi
        </h2>
        <span className="font-mono text-[9px] uppercase tracking-wider text-faint">
          N = {samples.length} SAMPEL
        </span>
      </div>

      <div className="scrollbar-slim overflow-x-auto">
        <table className="w-full min-w-[560px] text-left font-mono">
          <thead>
            <tr className="border-b border-line text-[9px] uppercase tracking-wider text-faint">
              <th scope="col" className="px-3 py-1.5 font-medium">
                Parameter
              </th>
              <th scope="col" className="px-2 py-1.5 font-medium">
                Unit
              </th>
              <th scope="col" className="px-2 py-1.5 font-medium">
                Live
              </th>
              <th scope="col" className="px-2 py-1.5 font-medium">
                Min
              </th>
              <th scope="col" className="px-2 py-1.5 font-medium">
                Max
              </th>
              <th scope="col" className="px-2 py-1.5 font-medium">
                Avg
              </th>
              <th scope="col" className="px-2 py-1.5 font-medium">
                Δ
              </th>
              <th scope="col" className="px-3 py-1.5 font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody className="text-[11px] tabular-nums">
            {rows.map((row) => {
              const threshold = evaluateThreshold(row.key, row.live)
              return (
                <tr key={row.key} className="border-b border-line last:border-b-0">
                  <td className="px-3 py-1.5 font-medium text-ink">{row.label}</td>
                  <td className="px-2 py-1.5 text-faint">{row.unit}</td>
                  <td className="px-2 py-1.5 font-semibold text-ink">
                    {row.format(row.live)}
                  </td>
                  <td className="px-2 py-1.5 text-dim">{row.format(row.min)}</td>
                  <td className="px-2 py-1.5 text-dim">{row.format(row.max)}</td>
                  <td className="px-2 py-1.5 text-dim">{row.format(row.avg)}</td>
                  <td className="px-2 py-1.5 text-ink/80">
                    {row.delta > 0 ? '+' : ''}
                    {row.format(row.delta)}
                  </td>
                  <td className="px-3 py-1.5">
                    <span
                      className={`inline-flex items-center gap-1.5 text-[9px] font-semibold uppercase tracking-wider ${THRESHOLD_TEXT[threshold.level]}`}
                    >
                      <Led color={THRESHOLD_LED[threshold.level]} />
                      {threshold.label}
                    </span>
                  </td>
                </tr>
              )
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-3 py-6 text-center text-[10px] uppercase tracking-wider text-dim">
                  Menunggu sampel
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Progres fermentasi (turunan dari tren pH) */}
      <div className="flex items-center gap-3 border-t border-line px-3 py-2">
        <span className="font-mono text-[9px] font-medium uppercase tracking-wider text-faint">
          Progres fermentasi
        </span>
        <div
          className="h-1 flex-1 bg-line"
          role="progressbar"
          aria-valuenow={stage ? Math.round(stage.progress) : 0}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progres fermentasi"
        >
          <div
            className="h-full bg-copper"
            style={{ width: `${stage ? stage.progress : 0}%` }}
          />
        </div>
        <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-copper-bright">
          {stage ? stage.label : '—'}
        </span>
        <span className="font-mono text-[10px] tabular-nums text-faint">
          {stage ? `${Math.round(stage.progress)}%` : '—'}
        </span>
      </div>
    </section>
  )
}
