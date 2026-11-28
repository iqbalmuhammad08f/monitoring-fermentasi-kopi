import type { ReactNode } from 'react'
import { Antenna, Cable, Database, GitBranch } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { appConfig } from '../config'
import { CYCLE_PHASES } from '../utils/cycle'
import { Icon } from './ui/Icon'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5">
      <span className="shrink-0 font-mono text-[9px] uppercase tracking-wider text-faint">
        {label}
      </span>
      <span className="min-w-0 break-all text-right font-mono text-[10px] tabular-nums text-ink/90">
        {children}
      </span>
    </div>
  )
}

function ConfigCard({
  icon,
  title,
  children,
}: {
  icon: LucideIcon
  title: string
  children: ReactNode
}) {
  return (
    <article className="elevated">
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <Icon icon={icon} size={12} className="text-copper-bright" />
        <h2 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
          {title}
        </h2>
      </header>
      <div className="divide-y divide-line px-3 py-1">{children}</div>
    </article>
  )
}

export function SettingsPanel() {
  const historyEndpoint = `${appConfig.api.baseUrl.replace(/\/+$/, '')}/api/devices/${appConfig.deviceId}/telemetry?from=<ts>&to=<ts>`
  const latestEndpoint = `${appConfig.api.baseUrl.replace(/\/+$/, '')}/api/devices/${appConfig.deviceId}/telemetry/latest`

  return (
    <div className="grid gap-3 md:grid-cols-2">
      <ConfigCard icon={Database} title="Mode Data">
        <Row label="Sumber aktif">
          {appConfig.useMockData
            ? 'MOCK TELEMETRY SOURCE'
            : appConfig.liveSource === 'mqtt'
              ? 'MQTT TELEMETRY SOURCE'
              : 'REST API SOURCE'}
        </Row>
        <Row label="VITE_USE_MOCK_DATA">{String(appConfig.useMockData)}</Row>
        <Row label="VITE_LIVE_SOURCE">{appConfig.liveSource}</Row>
        <Row label="Dev ID">{appConfig.deviceId}</Row>
      </ConfigCard>

      <ConfigCard icon={Antenna} title="MQTT over WebSocket">
        <Row label="Broker URL">{appConfig.mqtt.url}</Row>
        <Row label="Topik">{appConfig.mqtt.topic}</Row>
        <Row label="Username">{appConfig.mqtt.username || '—'}</Row>
        <Row label="Password">{appConfig.mqtt.password ? '••••••' : '—'}</Row>
      </ConfigCard>

      <ConfigCard icon={Cable} title="REST API (Histori)">
        <Row label="Base URL">{appConfig.api.baseUrl}</Row>
        <Row label="GET histori">{historyEndpoint}</Row>
        <Row label="GET latest">{latestEndpoint}</Row>
      </ConfigCard>

      <ConfigCard icon={GitBranch} title="Siklus Perangkat (ESP32)">
        <Row label="Durasi siklus">05:00 (300 dtk)</Row>
        <Row label="Interval publikasi">1 sampel / 5 menit</Row>
        {CYCLE_PHASES.map((p) => (
          <Row key={p.state} label={`Fase ${p.label}`}>
            {p.durationLabel} — {p.description}
          </Row>
        ))}
      </ConfigCard>

      <article className="elevated md:col-span-2">
        <div className="px-3 py-3">
          <p className="text-[11px] leading-relaxed text-dim">
            Integrasi backend cukup dengan mengubah variabel di file{' '}
            <code className="rounded-[1px] bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink/90">
              .env
            </code>{' '}
            (mis.{' '}
            <code className="rounded-[1px] bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink/90">
              VITE_USE_MOCK_DATA=false
            </code>
            ). Kerangka koneksi tersedia di{' '}
            <code className="rounded-[1px] bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink/90">
              src/services/mqttTelemetrySource.ts
            </code>{' '}
            dan{' '}
            <code className="rounded-[1px] bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink/90">
              src/services/restApiSource.ts
            </code>
            , dipilih oleh{' '}
            <code className="rounded-[1px] bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink/90">
              src/services/telemetryServiceFactory.ts
            </code>
            . Komponen UI tidak perlu diubah.
          </p>
        </div>
      </article>
    </div>
  )
}
