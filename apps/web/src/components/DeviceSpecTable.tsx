import type { ReactNode } from 'react'
import type { ConfigStatus, DeviceSummary, ReadingPoint } from '../types/api'
import { formatFullDateTime, formatRelative } from '../utils/format'
import { Led, type LedColor } from './ui/Led'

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

const CONFIG_LED: Record<ConfigStatus, { color: LedColor; label: string }> = {
  applied: { color: 'ok', label: 'APPLIED' },
  pending: { color: 'off', label: 'PENDING' },
  rejected: { color: 'danger', label: 'REJECTED' },
}

interface DeviceSpecTableProps {
  device: DeviceSummary | null
  latest: ReadingPoint | null
  configVersion: number | null
  configStatus: ConfigStatus | null
}

/** Spesifikasi perangkat dari telemetry terakhir (bukan konstanta statis). */
export function DeviceSpecTable({ device, latest, configVersion, configStatus }: DeviceSpecTableProps) {
  const health = latest?.health
  const config = configStatus ? CONFIG_LED[configStatus] : null

  return (
    <article className="flex h-full flex-col">
      <header className="flex items-center justify-between border-b border-line px-3 py-2">
        <h2 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
          Spesifikasi Alat
        </h2>
        {config && (
          <span
            className={`inline-flex items-center gap-1.5 font-mono text-[9px] font-semibold uppercase tracking-wider ${
              config.color === 'danger' ? 'text-danger' : config.color === 'ok' ? 'text-ok' : 'text-dim'
            }`}
          >
            <Led color={config.color} />
            CFG {config.label}
          </span>
        )}
      </header>

      <dl className="divide-y divide-line">
        <Row label="Device ID">{device?.device_id ?? '—'}</Row>
        <Row label="Firmware">{device?.firmware_version ?? '—'}</Row>
        <Row label="RSSI">{health?.rssi !== null && health?.rssi !== undefined ? `${health.rssi} dBm` : '--'}</Row>
        <Row label="Uptime">{health?.uptime_s !== null && health?.uptime_s !== undefined ? `${health.uptime_s} s` : '--'}</Row>
        <Row label="Free heap">
          {health?.free_heap !== null && health?.free_heap !== undefined
            ? `${(health.free_heap / 1024).toFixed(1)} KB`
            : '--'}
        </Row>
        <Row label="Buffer pending">
          <span className={health?.buffer_pending ? 'text-info' : undefined}>
            {health?.buffer_pending ?? 0} record
          </span>
        </Row>
        <Row label="Sampel terakhir">
          {latest ? formatFullDateTime(latest.recorded_at) : '—'}
        </Row>
        <Row label="Diterima">{device ? formatRelative(device.last_seen_at) : '—'}</Row>
        <Row label="Config version">v{configVersion ?? '—'}</Row>
        <Row label="Seq">{latest?.seq ?? '—'}</Row>
      </dl>

      <p className="mt-auto border-t border-line px-3 py-2 font-mono text-[8px] uppercase leading-relaxed tracking-wider text-faint">
        1 sampel / 10 s · MQTT QoS 0 → dedupe msg_id · WS realtime
      </p>
    </article>
  )
}
