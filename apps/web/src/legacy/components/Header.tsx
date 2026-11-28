import { useEffect, useState } from 'react'
import type { ConnectionStatus, TelemetrySample } from '../types/telemetry'
import { appConfig } from '../config'
import { formatClock, formatRelative } from '../utils/format'
import { ConnectionBadge } from './ConnectionBadge'

function LiveClock() {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])

  const h = String(now.getHours()).padStart(2, '0')
  const m = String(now.getMinutes()).padStart(2, '0')
  const s = String(now.getSeconds()).padStart(2, '0')
  return (
    <span className="font-mono tabular-nums text-dim">
      {h}:{m}:{s}
    </span>
  )
}

interface HeaderProps {
  status: ConnectionStatus
  latest: TelemetrySample | null
  loading: boolean
}

export function Header({ status, latest, loading }: HeaderProps) {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-5 gap-y-1.5 px-4 py-2.5">
        <div className="flex min-w-0 items-baseline gap-3">
          <h1 className="whitespace-nowrap font-serif text-[19px] italic leading-none text-ink">
            Kopi Fermentasi Monitor
          </h1>
          <span className="hidden font-mono text-[9px] uppercase tracking-wider text-faint md:inline">
            IoT Telemetry Console
          </span>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[10px] uppercase tracking-wider">
          <span className="hidden text-faint lg:inline">
            DEV <span className="text-ink">{appConfig.deviceId}</span>
          </span>
          <span className="hidden max-w-64 truncate text-faint xl:inline">
            TOPIC <span className="text-dim">{appConfig.mqtt.topic}</span>
          </span>
          {latest && (
            <span className="hidden text-faint sm:inline">
              LAST{' '}
              <span className="text-dim">
                {loading ? '—' : `${formatRelative(latest.ts)} · ${formatClock(latest.ts)}`}
              </span>
            </span>
          )}
          <span
            className={`chip ${
              appConfig.useMockData ? 'border-warn/30 text-warn' : 'border-info/30 text-info'
            }`}
          >
            <span aria-hidden className={`led ${appConfig.useMockData ? 'bg-warn' : 'bg-info'}`} />
            {appConfig.useMockData ? 'SIM' : appConfig.liveSource.toUpperCase()}
          </span>
          <ConnectionBadge status={status} />
          <LiveClock />
        </div>
      </div>
    </header>
  )
}
