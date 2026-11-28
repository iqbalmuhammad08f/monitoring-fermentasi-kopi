import { useMemo } from 'react'
import { Download } from 'lucide-react'
import type { TelemetrySample } from '../types/telemetry'
import { appConfig } from '../config'
import { formatFullDateTime, formatEtoh, formatPh, formatTemp } from '../utils/format'
import { StateBadge } from './StateBadge'
import { Icon } from './ui/Icon'

const VISIBLE_ROWS = 200

function downloadCsv(samples: readonly TelemetrySample[]): void {
  const header = 'ts,waktu,dev_id,suhu_c,ph,etoh_ppm,state'
  const lines = samples.map((s) => {
    const iso = new Date(s.ts * 1000).toISOString()
    return `${s.ts},"${iso}",${s.dev_id},${s.tmp},${s.ph},${s.etoh},${s.state}`
  })
  const blob = new Blob([`${header}\n${lines.join('\n')}\n`], {
    type: 'text/csv;charset=utf-8',
  })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `telemetri_${appConfig.deviceId}_${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  URL.revokeObjectURL(url)
}

export function DataTable({ samples }: { samples: TelemetrySample[] }) {
  const rows = useMemo(() => {
    const desc = [...samples].reverse()
    return desc.slice(0, VISIBLE_ROWS)
  }, [samples])

  return (
    <section className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-1.5">
        <h2 className="mr-auto font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
          Riwayat Data
        </h2>
        <p className="font-mono text-[9px] tabular-nums text-faint">
          {rows.length} / {samples.length} SAMPEL
        </p>
        <button
          type="button"
          onClick={() => downloadCsv(samples)}
          className="inline-flex cursor-pointer items-center gap-1.5 border border-line bg-elevated px-2 py-1 font-mono text-[9px] font-medium uppercase tracking-wider text-dim transition-colors duration-150 hover:text-ink active:bg-raised"
        >
          <Icon icon={Download} size={11} />
          CSV
        </button>
      </header>

      <div className="scrollbar-slim max-h-[38rem] flex-1 overflow-auto">
        <table className="w-full min-w-[36rem] text-left">
          <thead className="sticky top-0 z-10 bg-surface">
            <tr className="border-b border-line font-mono text-[9px] uppercase tracking-wider text-faint">
              <th scope="col" className="px-3 py-1.5 font-medium">
                Waktu
              </th>
              <th scope="col" className="px-2 py-1.5 font-medium">
                Suhu
              </th>
              <th scope="col" className="px-2 py-1.5 font-medium">
                pH
              </th>
              <th scope="col" className="px-2 py-1.5 font-medium">
                Etanol
              </th>
              <th scope="col" className="px-3 py-1.5 font-medium">
                Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line font-mono text-[11px] tabular-nums">
            {rows.map((s) => (
              <tr key={s.ts} className="transition-colors duration-100 hover:bg-elevated/60">
                <td className="whitespace-nowrap px-3 py-1.5 text-ink/90">
                  {formatFullDateTime(s.ts)}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-info">{formatTemp(s.tmp)} °C</td>
                <td className="whitespace-nowrap px-2 py-1.5 text-copper-bright">
                  {formatPh(s.ph)}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-dim">{formatEtoh(s.etoh)} ppm</td>
                <td className="px-3 py-1.5">
                  <StateBadge state={s.state} />
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td
                  colSpan={5}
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
