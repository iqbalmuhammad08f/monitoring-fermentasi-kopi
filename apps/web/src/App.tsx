import { useEffect, useState } from 'react'
import { ConnectionBadge } from './components/ConnectionBadge'
import { Led } from './components/ui/Led'

/**
 * Kerangka sementara M3 LANGKAH 0.
 *
 * Pada tahap ini `apps/web` baru berisi lapisan visual (token, LED, badge,
 * skeleton). Dashboard fungsional (5 kartu sensor, grafik, panel katup, drawer
 * pengaturan) dibangun di M3.4 di atas `lib/api.ts` + `lib/realtime.ts`.
 *
 * Halaman ini sengaja menampilkan keadaan sebenarnya: memeriksa `/api/health`
 * dan `/api/overview` supaya bisa dibuktikan backend + WebSocket hidup, tanpa
 * memalsukan data sensor.
 */

interface HealthInfo {
  status: string
  database: string
  mqtt: { state: string; topics: string[] }
}

interface DeviceInfo {
  device_id: string
  name: string
  status: string
  online: boolean
  stale_for_s: number | null
  firmware_version: string | null
}

export default function App() {
  const [health, setHealth] = useState<HealthInfo | null>(null)
  const [device, setDevice] = useState<DeviceInfo | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const load = async (): Promise<void> => {
      try {
        const [healthRes, overviewRes] = await Promise.all([
          fetch('/api/health'),
          fetch('/api/overview'),
        ])
        if (!healthRes.ok || !overviewRes.ok) throw new Error(`HTTP ${healthRes.status}`)
        const healthBody = (await healthRes.json()) as HealthInfo
        const overviewBody = (await overviewRes.json()) as { device: DeviceInfo }
        if (cancelled) return
        setHealth(healthBody)
        setDevice(overviewBody.device)
        setError(null)
      } catch (err) {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Gagal menghubungi backend')
      }
    }
    void load()
    const timer = setInterval(() => void load(), 10_000)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])

  const mqttState = health?.mqtt.state ?? 'disabled'

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-40 border-b border-line bg-canvas">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-5 gap-y-1.5 px-4 py-2.5">
          <h1 className="whitespace-nowrap font-serif text-[19px] italic leading-none text-ink">
            Kopi Fermentasi Monitor
          </h1>
          <span className="hidden font-mono text-[9px] uppercase tracking-wider text-faint md:inline">
            M3 · LANGKAH 0
          </span>
          <div className="ml-auto flex items-center gap-4 font-mono text-[10px] uppercase tracking-wider">
            <span className="text-faint">
              DEV <span className="text-ink">{device?.device_id ?? '—'}</span>
            </span>
            <span className={`chip ${device?.online ? 'text-ok' : 'text-danger'}`}>
              <Led color={device?.online ? 'ok' : 'danger'} pulse={device?.online} />
              {device?.online ? 'ONLINE' : 'OFFLINE'}
            </span>
            <ConnectionBadge status={error ? 'error' : mqttState === 'connected' ? 'live' : 'connecting'} />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] px-4 py-4">
        <section className="surface p-4">
          <h2 className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
            Status integrasi
          </h2>
          <dl className="mt-2 divide-y divide-line font-mono text-[11px]">
            <div className="flex justify-between gap-4 py-1.5">
              <dt className="text-faint">Backend</dt>
              <dd className={error ? 'text-danger' : 'text-ok'}>
                {error ? `GAGAL · ${error}` : `OK · database ${health?.database ?? '—'}`}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-1.5">
              <dt className="text-faint">MQTT</dt>
              <dd className="text-ink/90">{mqttState}</dd>
            </div>
            <div className="flex justify-between gap-4 py-1.5">
              <dt className="text-faint">Data terakhir</dt>
              <dd className="text-ink/90">
                {device?.stale_for_s === null || device?.stale_for_s === undefined
                  ? '—'
                  : `${device.stale_for_s} detik lalu`}
              </dd>
            </div>
            <div className="flex justify-between gap-4 py-1.5">
              <dt className="text-faint">Firmware</dt>
              <dd className="text-ink/90">{device?.firmware_version ?? '—'}</dd>
            </div>
          </dl>
          <p className="mt-3 border-t border-line pt-2 text-[11px] leading-relaxed text-dim">
            Dashboard penuh (5 kartu sensor, grafik 1j/6j/24j, panel katup, drawer
            pengaturan) dibangun di M3.4 di atas kontrak <code>/api/overview</code>,{' '}
            <code>/api/readings</code>, <code>PUT /api/config</code>,{' '}
            <code>POST /api/valve</code>, dan WebSocket <code>/ws</code>. Kerangka
            visual lama ada di <code>src/legacy/</code> sebagai referensi.
          </p>
        </section>
      </main>

      <footer className="mx-auto max-w-[1440px] px-4 pb-4">
        <p className="border-t border-line pt-2.5 text-center font-mono text-[9px] uppercase tracking-wider text-faint">
          1 SAMPEL / 10 S · REACT + RECHARTS + SOCKET.IO
        </p>
      </footer>
    </div>
  )
}
