import { useEffect, useState } from 'react'
import type { ConfigStatus, DeviceSummary, ReadingPoint } from '../types/api'
import { formatRelative } from '../utils/format'
import { ConnectionBadge, type ConnectionStatus } from './ConnectionBadge'
import { Led } from './ui/Led'

interface HeaderProps {
  device: DeviceSummary | null
  latest: ReadingPoint | null
  realtimeState: 'connecting' | 'live' | 'polling' | 'offline'
  configStatus: ConfigStatus | null
  loading: boolean
  onOpenSettings: () => void
}

function LiveClock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <span className="font-mono tabular-nums text-dim">
      {String(now.getHours()).padStart(2, '0')}:{String(now.getMinutes()).padStart(2, '0')}:
      {String(now.getSeconds()).padStart(2, '0')}
    </span>
  )
}

/** Badge "data terakhir X detik" — dihitung ulang tiap detik, bukan saat render. */
function LastSeen({ lastSeenAt }: { lastSeenAt: string | null }) {
  const [, forceTick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => forceTick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return <span className="text-dim">{formatRelative(lastSeenAt)}</span>
}

export function Header({
  device,
  latest,
  realtimeState,
  configStatus,
  loading,
  onOpenSettings,
}: HeaderProps) {
  const online = device?.online ?? false
  const bufferPending = latest?.health.buffer_pending ?? 0
  const connection: ConnectionStatus = realtimeState

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-5 gap-y-1.5 px-4 py-2.5">
        <div className="flex min-w-0 flex-col">
          <div className="flex items-baseline gap-3">
            {/*
              Brand statis, BUKAN device.name. Nama device ("Fermenter 01")
              adalah identitas alat dan bisa berganti bila ada unit kedua;
              judul dashboard harus tetap sama. Nama + lokasi pindah ke
              subjudul agar tidak tercampur dengan brand.
            */}
            <h1 className="whitespace-nowrap font-serif text-[19px] italic leading-none text-ink">
              Fermenter Kopi
            </h1>
            <span className="hidden font-mono text-[9px] uppercase tracking-wider text-faint md:inline">
              {device?.name ?? 'IoT Telemetry Console'}
              {device?.location ? ` · ${device.location}` : ''}
            </span>
          </div>
          <span className="mt-1 font-mono text-[9px] uppercase tracking-wider text-faint">
            {device?.device_id ?? '—'} · FW {device?.firmware_version ?? '—'}
          </span>
        </div>

        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-1.5 font-mono text-[10px] uppercase tracking-wider">
          <span className={`chip ${online ? 'border-ok/40 text-ok' : 'border-danger/40 text-danger'}`}>
            <Led color={online ? 'ok' : 'danger'} pulse={online} />
            {online ? 'ONLINE' : 'OFFLINE'}
          </span>

          <span className="text-faint">
            DATA {loading ? '—' : <LastSeen lastSeenAt={device?.last_seen_at ?? null} />}
          </span>

          {bufferPending > 0 && (
            <span className="chip border-info/40 text-info" title="Record menunggu dikirim ulang setelah offline">
              <Led color="info" />
              BUFFER {bufferPending}
            </span>
          )}

          {configStatus === 'pending' && (
            <span className="chip border-line-strong text-dim" title="Config terkirim, menunggu ACK alat">
              <Led color="off" />
              CONFIG PENDING
            </span>
          )}
          {configStatus === 'rejected' && (
            <span className="chip border-danger/40 text-danger" title="Alat menolak config">
              <Led color="danger" />
              CONFIG DITOLAK
            </span>
          )}

          <ConnectionBadge status={connection} />

          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex cursor-pointer items-center gap-1.5 border border-line bg-elevated px-2 py-1 font-mono text-[9px] font-medium uppercase tracking-wider text-dim transition-colors duration-150 hover:text-ink active:bg-raised"
          >
            Pengaturan
          </button>

          <LiveClock />
        </div>
      </div>
    </header>
  )
}
