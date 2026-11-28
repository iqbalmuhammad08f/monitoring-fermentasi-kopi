import { Led, type LedColor } from './ui/Led'

/**
 * Status koneksi data dari sudut pandang dashboard.
 * `live` = WebSocket tersambung, `polling` = fallback 10 detik (PRD §12.6).
 */
export type ConnectionStatus = 'connecting' | 'live' | 'polling' | 'offline' | 'error'

const STATUS_META: Record<ConnectionStatus, { label: string; color: LedColor; pulse: boolean }> = {
  connecting: { label: 'LINK…', color: 'warn', pulse: true },
  live: { label: 'LIVE', color: 'ok', pulse: true },
  polling: { label: 'POLL 10S', color: 'warn', pulse: false },
  offline: { label: 'NO LINK', color: 'danger', pulse: false },
  error: { label: 'FAULT', color: 'danger', pulse: true },
}

/** Indikator koneksi kotak: LED mikro sejajar teks mono uppercase. */
export function ConnectionBadge({ status }: { status: ConnectionStatus }) {
  const meta = STATUS_META[status]
  return (
    <span
      className={`chip ${meta.color === 'ok' ? 'text-ok' : meta.color === 'warn' ? 'text-warn' : meta.color === 'off' ? 'text-dim' : 'text-danger'}`}
      role="status"
      aria-live="polite"
    >
      <Led color={meta.color} pulse={meta.pulse} />
      {meta.label}
    </span>
  )
}
