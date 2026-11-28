import type { ReactNode } from 'react'
import type { ConnectionStatus, TelemetrySample } from '../types/telemetry'
import { appConfig } from '../config'
import { formatFullDateTime } from '../utils/format'
import { Led, type LedColor } from './ui/Led'

const CONNECTION_LED: Record<ConnectionStatus, { color: LedColor; label: string }> = {
  connecting: { color: 'warn', label: 'CONNECTING' },
  live: { color: 'ok', label: 'LIVE' },
  mock: { color: 'ok', label: 'SIM' },
  offline: { color: 'danger', label: 'OFFLINE' },
  error: { color: 'danger', label: 'FAULT' },
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 px-3 py-1.5">
      <dt className="shrink-0 font-mono text-[9px] uppercase tracking-wider text-faint">{label}</dt>
      <dd className="min-w-0 break-all text-right font-mono text-[10px] tabular-nums text-ink/90">
        {children}
      </dd>
    </div>
  )
}

interface DeviceSpecTableProps {
  latest: TelemetrySample | null
  status: ConnectionStatus
}

/** Device & broker spec — tabel key-value rapat dengan pemisah hairline. */
export function DeviceSpecTable({ latest, status }: DeviceSpecTableProps) {
  const conn = CONNECTION_LED[status]
  return (
    <article className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <h2 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
          Device Spec
        </h2>
        <span
          className={`inline-flex items-center gap-1.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${
            conn.color === 'danger' ? 'text-danger' : conn.color === 'warn' ? 'text-warn' : 'text-ok'
          }`}
        >
          <Led color={conn.color} pulse={conn.color !== 'off'} />
          {conn.label}
        </span>
      </header>

      <dl className="divide-y divide-line">
        <Row label="Dev ID">{appConfig.deviceId}</Row>
        <Row label="MQTT Topic">{appConfig.mqtt.topic}</Row>
        <Row label="Broker">{appConfig.mqtt.url}</Row>
        <Row label="Last TS">
          {latest ? formatFullDateTime(latest.ts) : '—'}
        </Row>
        <Row label="Interval">300 S</Row>
        <Row label="Source">
          {appConfig.useMockData ? 'MOCK' : appConfig.liveSource.toUpperCase()}
        </Row>
        <Row label="Payload State">{latest ? latest.state : '—'}</Row>
      </dl>

      <p className="mt-auto border-t border-line px-3 py-2 font-mono text-[8px] uppercase tracking-wider leading-relaxed text-faint">
        MQTT over WebSocket · qos 0 · reconnect 3 S
      </p>
    </article>
  )
}
