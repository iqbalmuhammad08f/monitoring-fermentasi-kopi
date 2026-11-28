import { useMemo, useState } from 'react'
import { Pause, Play, RefreshCw } from 'lucide-react'
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { TelemetrySample } from '../types/telemetry'
import { downsample, formatDateTime, formatEtoh, formatPh, formatTemp } from '../utils/format'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'
import { Led } from './ui/Led'

interface RangeOption {
  key: string
  label: string
  seconds: number
}

const RANGES: readonly RangeOption[] = [
  { key: '1h', label: '1H', seconds: 3600 },
  { key: '6h', label: '6H', seconds: 6 * 3600 },
  { key: '24h', label: '24H', seconds: 24 * 3600 },
  { key: '7d', label: '7D', seconds: 7 * 24 * 3600 },
]

const MAX_POINTS = 900

export interface ChartPoint {
  ts: number
  tmp: number
  ph: number
  etoh: number
}

const AXIS_TICK = { fill: '#666d75', fontSize: 9, fontFamily: 'JetBrains Mono' }

function tickFormatter(seconds: number, value: number): string {
  const d = new Date(value * 1000)
  if (seconds > 24 * 3600) {
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })
  }
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function CrosshairTooltip({
  active,
  payload,
}: {
  active?: boolean
  payload?: Array<{ payload?: ChartPoint }>
}) {
  if (!active || !payload || payload.length === 0) return null
  const point = payload[0]?.payload
  if (!point) return null
  return (
    <div className="min-w-[168px] border border-line-strong bg-elevated px-2.5 py-2 font-mono text-[10px] tabular-nums shadow-none">
      <p className="text-faint">{formatDateTime(point.ts)}</p>
      <div className="mt-1.5 space-y-1">
        <p className="flex items-center justify-between gap-3 text-ink/90">
          <span className="flex items-center gap-1.5 text-info">
            <Led color="info" /> SUHU
          </span>
          <span className="font-semibold text-ink">{formatTemp(point.tmp)} °C</span>
        </p>
        <p className="flex items-center justify-between gap-3 text-ink/90">
          <span className="flex items-center gap-1.5 text-copper-bright">
            <Led color="copper" /> PH
          </span>
          <span className="font-semibold text-ink">{formatPh(point.ph)}</span>
        </p>
        <p className="flex items-center justify-between gap-3 text-ink/90">
          <span className="flex items-center gap-1.5 text-dim">
            <Led color="off" /> ETANOL
          </span>
          <span className="font-semibold text-ink">{formatEtoh(point.etoh)} ppm</span>
        </p>
      </div>
    </div>
  )
}

interface TelemetryChartProps {
  samples: TelemetrySample[]
  paused: boolean
  onTogglePause: () => void
  onRefresh: () => void
}

export function TelemetryChart({ samples, paused, onTogglePause, onRefresh }: TelemetryChartProps) {
  const [rangeKey, setRangeKey] = useState<string>('24h')
  const reducedMotion = usePrefersReducedMotion()
  const range = RANGES.find((r) => r.key === rangeKey) ?? RANGES[2]

  const data = useMemo<ChartPoint[]>(() => {
    // oxlint-disable-next-line react/purity -- cutoff sengaja mengikuti pembaruan data (tidak dipaku saat render)
    const cutoff = Math.floor(Date.now() / 1000) - range.seconds
    const filtered = samples.filter((s) => s.ts >= cutoff)
    return downsample(filtered, MAX_POINTS)
  }, [samples, range.seconds])

  return (
    <section className="flex flex-col">
      {/* Bar instrumen chart */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line px-3 py-1.5">
        <h2 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
          Tren Telemetri
        </h2>
        <div className="flex items-center gap-3 font-mono text-[9px] uppercase tracking-wider">
          <span className="flex items-center gap-1.5 text-info">
            <Led color="info" /> Suhu
          </span>
          <span className="flex items-center gap-1.5 text-copper-bright">
            <Led color="copper" /> pH
          </span>
          <span className="flex items-center gap-1.5 text-dim">
            <Led color="off" /> Etanol
          </span>
        </div>

        <div className="ml-auto flex items-center gap-1">
          <div className="flex" role="group" aria-label="Rentang waktu">
            {RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => setRangeKey(r.key)}
                aria-pressed={rangeKey === r.key}
                className={`cursor-pointer border-y border-l px-1.5 py-1 font-mono text-[9px] uppercase tracking-wider transition-colors duration-150 first:border-l last:border-r ${
                  rangeKey === r.key
                    ? 'border-copper/50 bg-copper/10 text-copper-bright'
                    : 'border-line bg-elevated text-dim hover:text-ink active:bg-raised'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onTogglePause}
            aria-pressed={paused}
            title={paused ? 'Lanjutkan live' : 'Jeda live'}
            className={`grid h-[24px] w-[24px] cursor-pointer place-items-center border transition-colors duration-150 ${
              paused
                ? 'border-warn/50 bg-warn/10 text-warn'
                : 'border-line bg-elevated text-dim hover:text-ink active:bg-raised'
            }`}
          >
            {paused ? <Play size={11} strokeWidth={1.75} aria-hidden /> : <Pause size={11} strokeWidth={1.75} aria-hidden />}
          </button>
          <button
            type="button"
            onClick={onRefresh}
            title="Muat ulang riwayat"
            className="grid h-[24px] w-[24px] cursor-pointer place-items-center border border-line bg-elevated text-dim transition-colors duration-150 hover:text-ink active:bg-raised"
          >
            <RefreshCw size={11} strokeWidth={1.75} aria-hidden />
          </button>
          {paused && (
            <span className="chip border-warn/30 text-warn">
              <Led color="warn" /> PAUSED
            </span>
          )}
        </div>
      </div>

      {/* Area plot */}
      <div className="p-2">
        {data.length === 0 ? (
          <p className="py-20 text-center font-mono text-[10px] uppercase tracking-wider text-dim">
            Belum ada data pada rentang ini
          </p>
        ) : (
          <div
            className="h-[320px] sm:h-[380px]"
            role="img"
            aria-label={`Grafik telemetri multi-sumbu (suhu, pH, etanol) dalam ${RANGES.find((r) => r.key === rangeKey)?.label}`}
          >
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 8, right: 4, bottom: 2, left: 4 }}>
                <CartesianGrid stroke="#1f2228" strokeDasharray="1 4" vertical={false} />
                <XAxis
                  dataKey="ts"
                  type="number"
                  scale="time"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={(v: number) => tickFormatter(range.seconds, v)}
                  tick={AXIS_TICK}
                  axisLine={{ stroke: '#31353d' }}
                  tickLine={false}
                  minTickGap={56}
                  height={18}
                />
                <YAxis
                  yAxisId="tmp"
                  orientation="left"
                  width={32}
                  domain={['auto', 'auto']}
                  tick={{ ...AXIS_TICK, fill: '#7fa7c9' }}
                  axisLine={{ stroke: '#31353d' }}
                  tickLine={false}
                  tickFormatter={(v: number) => String(Math.round(v))}
                />
                <YAxis
                  yAxisId="ph"
                  orientation="right"
                  width={32}
                  domain={['auto', 'auto']}
                  tick={{ ...AXIS_TICK, fill: '#e0a175' }}
                  axisLine={{ stroke: '#31353d' }}
                  tickLine={false}
                  tickFormatter={(v: number) => v.toFixed(1)}
                />
                <YAxis
                  yAxisId="etoh"
                  orientation="right"
                  width={40}
                  domain={[0, 'auto']}
                  tick={{ ...AXIS_TICK, fill: '#9aa1a9' }}
                  axisLine={{ stroke: '#31353d' }}
                  tickLine={false}
                  tickFormatter={(v: number) => String(Math.round(v))}
                />
                <Tooltip
                  content={<CrosshairTooltip />}
                  cursor={{ stroke: '#9aa1a9', strokeWidth: 1, strokeDasharray: '2 3' }}
                />

                {/* Zona aman / ambang */}
                <ReferenceArea
                  yAxisId="ph"
                  y1={3.8}
                  y2={5.5}
                  fill="#4cbb79"
                  fillOpacity={0.05}
                  stroke="#4cbb79"
                  strokeOpacity={0.28}
                  strokeDasharray="4 4"
                />
                <ReferenceLine
                  yAxisId="etoh"
                  y={300}
                  stroke="#e2a03f"
                  strokeDasharray="5 4"
                  strokeOpacity={0.6}
                />
                <ReferenceLine
                  yAxisId="tmp"
                  y={28}
                  stroke="#7fa7c9"
                  strokeDasharray="5 4"
                  strokeOpacity={0.4}
                />

                <Area
                  yAxisId="tmp"
                  type="monotone"
                  dataKey="tmp"
                  stroke="#7fa7c9"
                  strokeWidth={1.25}
                  fill="#7fa7c9"
                  fillOpacity={0.08}
                  dot={false}
                  activeDot={{ r: 2.5, strokeWidth: 0 }}
                  isAnimationActive={!reducedMotion}
                  animationDuration={500}
                />
                <Line
                  yAxisId="ph"
                  type="monotone"
                  dataKey="ph"
                  stroke="#c97b4a"
                  strokeWidth={1.25}
                  dot={false}
                  activeDot={{ r: 2.5, strokeWidth: 0 }}
                  isAnimationActive={!reducedMotion}
                  animationDuration={500}
                />
                <Area
                  yAxisId="etoh"
                  type="monotone"
                  dataKey="etoh"
                  stroke="#9aa1a9"
                  strokeWidth={1}
                  fill="#9aa1a9"
                  fillOpacity={0.05}
                  dot={false}
                  activeDot={{ r: 2.5, strokeWidth: 0 }}
                  isAnimationActive={!reducedMotion}
                  animationDuration={500}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    </section>
  )
}
