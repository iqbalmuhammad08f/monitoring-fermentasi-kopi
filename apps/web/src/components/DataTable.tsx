import { useMemo } from 'react'
import type { ReadingPoint } from '../types/api'
import { formatFullDateTime, formatNumber } from '../utils/format'
import { SENSORS } from '../utils/thresholds'
import { Led } from './ui/Led'

const VISIBLE_ROWS = 200

/**
 * Tabel riwayat (PRD §7.2). Tanpa tombol CSV: ekspor di luar cakupan (PRD §3.2).
 * Kolom: waktu + 5 sensor + katup + buffered.
 */
export function DataTable({ history }: { history: ReadingPoint[] }) {
  const rows = useMemo(() => [...history].reverse().slice(0, VISIBLE_ROWS), [history])

  return (
    <section className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-1.5">
        <h2 className="mr-auto font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
          Riwayat Data
        </h2>
        <p className="font-mono text-[9px] tabular-nums text-faint">
          {rows.length} / {history.length} TITIK · TERBARU DULU
        </p>
      </header>

      <div className="scrollbar-slim max-h-[38rem] flex-1 overflow-auto">
        <table className="w-full min-w-[46rem] text-left">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="border-b border-line font-mono text-[9px] uppercase tracking-wider text-faint">
              <th scope="col" className="px-3 py-1.5 font-medium">Waktu</th>
              {SENSORS.map((sensor) => (
                <th key={sensor.key} scope="col" className="px-2 py-1.5 font-medium">
                  {sensor.label}
                </th>
              ))}
              <th scope="col" className="px-2 py-1.5 font-medium">Katup</th>
              <th scope="col" className="px-3 py-1.5 font-medium">Buffer</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line font-mono text-[11px] tabular-nums">
            {rows.map((point) => (
              <tr key={`${point.recorded_at}-${point.msg_id ?? point.seq ?? ''}`} className="transition-colors duration-100 hover:bg-elevated/60">
                <td className="whitespace-nowrap px-3 py-1.5 text-ink/90">
                  {formatFullDateTime(point.recorded_at)}
                </td>
                {SENSORS.map((sensor) => (
                  <td
                    key={sensor.key}
                    className={`whitespace-nowrap px-2 py-1.5 ${
                      point.sensors[sensor.key] === null ? 'text-warn/80' : 'text-ink/85'
                    }`}
                    title={point.sensors[sensor.key] === null ? 'Sensor tidak terbaca (null)' : undefined}
                  >
                    {formatNumber(point.sensors[sensor.key], sensor.digits)}
                    <span className="ml-1 text-[9px] text-faint">{sensor.unit}</span>
                  </td>
                ))}
                <td className="whitespace-nowrap px-2 py-1.5">
                  <span className="inline-flex items-center gap-1.5 text-[9px] uppercase tracking-wider text-dim">
                    <Led color={point.valve.state === 'open' ? 'info' : 'off'} />
                    {point.valve.state ?? '—'}
                    {point.valve.mode === 'manual' && <span className="text-warn">· MAN</span>}
                  </span>
                </td>
                <td className="whitespace-nowrap px-3 py-1.5">
                  {point.buffered ? (
                    <span className="text-info">ya</span>
                  ) : point.buffered === false ? (
                    <span className="text-faint">tidak</span>
                  ) : (
                    <span className="text-faint">—</span>
                  )}
                  {point.samples > 1 && (
                    <span className="ml-1 text-[9px] text-faint">({point.samples}×)</span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={SENSORS.length + 3}
                  className="px-3 py-14 text-center font-mono text-[10px] uppercase tracking-wider text-dim"
                >
                  Belum ada data telemetri tersimpan
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}
