import { useMemo, type ReactElement } from 'react'
import {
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
import type { DeviceConfig, ReadingPoint } from '../types/api'
import { formatAxisTick, formatDateTime, formatNumber } from '../utils/format'
import { RANGE_SECONDS, type RangeKey } from '../hooks/useDashboard'
import { SENSORS, thresholdRange } from '../utils/thresholds'
import { usePrefersReducedMotion } from '../hooks/usePrefersReducedMotion'
import { Led } from './ui/Led'

const RANGES: { key: RangeKey; label: string; short: string }[] = [
  { key: '1h', label: '1 jam', short: '1J' },
  { key: '6h', label: '6 jam', short: '6J' },
  { key: '24h', label: '24 jam', short: '24J' },
]

const AXIS_TICK = { fill: '#666d75', fontSize: 9, fontFamily: 'JetBrains Mono' }

/**
 * Tinggi plot per metrik (px). Lima baris bertumpuk dengan satu sumbu-X bersama.
 * 78 px memberi ruang 2 label sumbu-Y tanpa meluber ke baris berikutnya.
 */
const ROW_HEIGHT = 78

interface ChartPoint {
  ms: number
  suhu_must_c: number | null
  suhu_udara_c: number | null
  kelembaban_pct: number | null
  ph: number | null
  ethanol_mg_l: number | null
  samples: number
}

/**
 * Dot hanya untuk titik yang "terisolasi": nilai valid yang diapit `null`.
 *
 * Tanpa ini, satu pembacaan sah di antara dua gap tidak terlihat sama sekali
 * (`connectNulls={false}` + `dot={false}` membuat segmen sepanjang satu titik
 * tidak punya apa pun untuk digambar). Titik yang punya tetangga valid tidak
 * diberi dot agar 250+ sampel per jam tidak menjadi deretan titik.
 */
function isolatedDot(
  data: readonly ChartPoint[],
  key: keyof ChartPoint,
): (props: { cx?: number; cy?: number; index?: number }) => ReactElement | null {
  const isNull = (index: number): boolean => {
    const point = data[index]
    return !point || point[key] === null || point[key] === undefined
  }
  return ({ cx, cy, index }) => {
    if (cx === undefined || cy === undefined || index === undefined) return null
    if (isNull(index)) return null
    const leftGap = index === 0 || isNull(index - 1)
    const rightGap = index === data.length - 1 || isNull(index + 1)
    if (!leftGap && !rightGap) return null
    return <circle cx={cx} cy={cy} r={2} fill="currentColor" stroke="none" />
  }
}

interface TelemetryChartProps {
  history: ReadingPoint[]
  range: RangeKey
  onRangeChange: (range: RangeKey) => void
  coarsened: boolean
  interval: string
  onRefresh: () => void
  config: DeviceConfig | null
}

/**
 * Grafik lima metrik (PRD §7.2) sebagai *small multiples*.
 *
 * Satu grafik dengan lima sumbu-Y tidak mungkin terbaca: °C 18–32, %RH 60–90,
 * pH 3,8–5,5, dan mg/L 0–3 saling menimpa sehingga bentuk kurva hilang. Karena
 * itu tiap metrik mendapat barisnya sendiri dengan sumbu-Y sendiri, sementara
 * sumbu-X (waktu) dibagi bersama — tren tetap bisa dibandingkan secara vertikal.
 *
 * `connectNulls={false}`: titik `null` memutus garis, sehingga sensor yang gagal
 * terbaca terlihat sebagai gap, bukan garis lurus palsu.
 */
export function TelemetryChart({
  history,
  range,
  onRangeChange,
  coarsened,
  interval,
  onRefresh,
  config,
}: TelemetryChartProps) {
  const reducedMotion = usePrefersReducedMotion()
  const spanSeconds = RANGE_SECONDS[range]

  const data = useMemo<ChartPoint[]>(
    () =>
      history.map((point) => ({
        ms: Date.parse(point.recorded_at),
        suhu_must_c: point.sensors.suhu_must_c,
        suhu_udara_c: point.sensors.suhu_udara_c,
        kelembaban_pct: point.sensors.kelembaban_pct,
        ph: point.sensors.ph,
        ethanol_mg_l: point.sensors.ethanol_mg_l,
        samples: point.samples,
      })),
    [history],
  )

  return (
    <section className="flex flex-col">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-line px-3 py-1.5">
        <h2 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
          Tren Telemetri
        </h2>
        <span className="font-mono text-[9px] uppercase tracking-wider text-faint">
          {interval === 'raw' ? 'RAW · 10 S' : `BUCKET ${interval.toUpperCase()}`}
        </span>

        <div className="ml-auto flex items-center gap-1">
          {coarsened && (
            <span
              className="chip border-warn/40 text-warn"
              title="Jumlah titik melebihi batas; resolusi diturunkan otomatis agar grafik tetap ringan"
            >
              <Led color="warn" />
              RESOLUSI DITURUNKAN
            </span>
          )}
          <div className="flex" role="group" aria-label="Rentang waktu">
            {RANGES.map((r) => (
              <button
                key={r.key}
                type="button"
                onClick={() => onRangeChange(r.key)}
                aria-pressed={range === r.key}
                title={r.label}
                className={`cursor-pointer border-y border-l px-2 py-1 font-mono text-[9px] uppercase tracking-wider transition-colors duration-150 first:border-l last:border-r ${
                  range === r.key
                    ? 'border-copper/50 bg-copper/10 text-copper-bright'
                    : 'border-line bg-elevated text-dim hover:text-ink active:bg-raised'
                }`}
              >
                {r.short}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={onRefresh}
            title="Muat ulang riwayat"
            className="grid h-[24px] w-[24px] cursor-pointer place-items-center border border-line bg-elevated text-dim transition-colors duration-150 hover:text-ink active:bg-raised"
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M21 12a9 9 0 1 1-3-6.7" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>
        </div>
      </div>

      {data.length === 0 ? (
        <p className="py-20 text-center font-mono text-[10px] uppercase tracking-wider text-dim">
          Belum ada data pada rentang ini
        </p>
      ) : (
        <div className="flex flex-col divide-y divide-line">
          {SENSORS.map((sensor, index) => {
            const band = thresholdRange(sensor.key, config)
            const isLast = index === SENSORS.length - 1
            return (
              <div key={sensor.key} className="px-2 pt-1.5">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-1">
                  <span className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider" style={{ color: sensor.color }}>
                    <span aria-hidden className="h-[2px] w-3" style={{ background: sensor.color }} />
                    {sensor.label}
                  </span>
                  {/* Ambang diletakkan di kiri, bukan kanan: sisi kanan dipakai
                      label sumbu-Y dan keduanya akan bertabrakan pada baris pendek. */}
                  <span className="font-mono text-[9px] uppercase tracking-wider text-faint">
                    {band.min !== null && band.max !== null
                      ? `ambang ${formatNumber(band.min, sensor.digits)}–${formatNumber(band.max, sensor.digits)} ${sensor.unit}`
                      : band.max !== null
                        ? `ambang ≤ ${formatNumber(band.max, sensor.digits)} ${sensor.unit}`
                        : `satuan ${sensor.unit}`}
                  </span>
                </div>
                <div style={{ height: ROW_HEIGHT }} role="img" aria-label={`Grafik ${sensor.label}`}>
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={data} margin={{ top: 2, right: 6, bottom: 0, left: 0 }}>
                      <CartesianGrid stroke="#1f2228" strokeDasharray="1 4" vertical={false} />
                      <XAxis
                        dataKey="ms"
                        type="number"
                        scale="time"
                        domain={['dataMin', 'dataMax']}
                        tick={isLast ? AXIS_TICK : false}
                        tickFormatter={(value: number) => formatAxisTick(value, spanSeconds)}
                        axisLine={isLast ? { stroke: '#31353d' } : false}
                        tickLine={false}
                        minTickGap={56}
                        height={isLast ? 16 : 0}
                      />
                      <YAxis
                        orientation="right"
                        width={46}
                        domain={['auto', 'auto']}
                        // Hanya 2 label: nilai min & maks aktual. Lebih dari itu
                        // label bertabrakan karena barisnya pendek.
                        tickCount={2}
                        tick={{ ...AXIS_TICK, fill: sensor.color }}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(value: number) =>
                          formatNumber(value, sensor.digits === 2 ? 1 : 0)
                        }
                        padding={{ top: 6, bottom: 6 }}
                      />
                      <Tooltip
                        content={<ChartTooltip />}
                        cursor={{ stroke: '#9aa1a9', strokeWidth: 1, strokeDasharray: '2 3' }}
                      />

                      {band.min !== null && band.max !== null && (
                        <ReferenceArea
                          y1={band.min}
                          y2={band.max}
                          fill="#4cbb79"
                          fillOpacity={0.05}
                          stroke="#4cbb79"
                          strokeOpacity={0.22}
                          strokeDasharray="4 4"
                        />
                      )}
                      {band.max !== null && sensor.key === 'ethanol_mg_l' && (
                        <ReferenceLine y={band.max} stroke="#e2a03f" strokeDasharray="5 4" strokeOpacity={0.6} />
                      )}

                      <Line
                        type="monotone"
                        dataKey={sensor.key}
                        name={sensor.label}
                        stroke={sensor.color}
                        strokeWidth={1.25}
                        dot={isolatedDot(data, sensor.key)}
                        activeDot={{ r: 2.5, strokeWidth: 0 }}
                        connectNulls={false}
                        isAnimationActive={!reducedMotion}
                        animationDuration={400}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

function ChartTooltip({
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
    <div className="min-w-[190px] border border-line-strong bg-elevated px-2.5 py-2 font-mono text-[10px] tabular-nums">
      <p className="text-faint">{formatDateTime(new Date(point.ms).toISOString())}</p>
      <div className="mt-1.5 space-y-1">
        {SENSORS.map((sensor) => (
          <p key={sensor.key} className="flex items-center justify-between gap-3 text-ink/90">
            <span className="flex items-center gap-1.5" style={{ color: sensor.color }}>
              <span aria-hidden className="h-[2px] w-2" style={{ background: sensor.color }} />
              {sensor.short}
            </span>
            <span className="font-semibold text-ink">
              {formatNumber(point[sensor.key], sensor.digits)}
              <span className="ml-1 text-[9px] font-normal text-dim">{sensor.unit}</span>
            </span>
          </p>
        ))}
      </div>
      {point.samples > 1 && (
        <p className="mt-1 border-t border-line pt-1 text-[9px] uppercase tracking-wider text-faint">
          rata-rata {point.samples} sampel
        </p>
      )}
    </div>
  )
}
