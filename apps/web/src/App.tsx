import { lazy, Suspense, useState } from 'react'
import { Activity, Database, RefreshCw, Table2, TriangleAlert } from 'lucide-react'
import { useDashboard } from './hooks/useDashboard'
import type { ConfigPatch, ValveAction } from './types/api'
import { Header } from './components/Header'
import { SensorCards } from './components/SensorCards'
import { ParameterStrip } from './components/ParameterStrip'
import { ValvePanel } from './components/ValvePanel'
import { DeviceSpecTable } from './components/DeviceSpecTable'
import { DataTable } from './components/DataTable'
import { SettingsDrawer } from './components/SettingsDrawer'
import { ChartSkeleton, StripSkeleton, TableSkeleton } from './components/Skeletons'
import { Led } from './components/ui/Led'

/**
 * Recharts adalah dependensi terbesar (~450 KB). Dimuat terpisah agar kartu
 * sensor dan panel katup tampil lebih dulu; grafik menyusul tanpa memblokir.
 */
const TelemetryChart = lazy(() =>
  import('./components/TelemetryChart').then((module) => ({ default: module.TelemetryChart })),
)

type TabId = 'telemetry' | 'history'

const TABS: { id: TabId; label: string; icon: typeof Activity }[] = [
  { id: 'telemetry', label: 'Telemetri', icon: Activity },
  { id: 'history', label: 'Riwayat', icon: Table2 },
]

export default function App() {
  const dashboard = useDashboard()
  const [activeTab, setActiveTab] = useState<TabId>('telemetry')
  const [settingsOpen, setSettingsOpen] = useState(false)

  const { latest, config, history, loading } = dashboard
  const firstLoad = loading && history.length === 0
  const empty = !loading && history.length === 0 && !latest

  const handleValve = async (action: ValveAction, durationS?: number): Promise<void> => {
    await dashboard.sendValve(action, durationS)
  }

  const handleSaveConfig = async (patch: ConfigPatch): Promise<void> => {
    await dashboard.saveConfig(patch)
  }

  return (
    <div className="min-h-screen">
      <Header
        device={dashboard.device}
        latest={latest}
        realtimeState={dashboard.realtimeState}
        configStatus={dashboard.configStatus}
        loading={loading}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="mx-auto max-w-[1440px] px-4 py-3">
        {dashboard.error && (
          <div
            className="mb-3 flex flex-wrap items-center gap-3 border border-danger/40 bg-danger/10 px-3 py-2"
            role="alert"
          >
            <span className="flex items-center gap-2 font-mono text-[10px] font-semibold uppercase tracking-wider text-danger">
              <Led color="danger" pulse />
              <TriangleAlert size={12} strokeWidth={1.75} aria-hidden />
              Gangguan
            </span>
            <span className="mr-auto min-w-0 font-mono text-[11px] text-danger/90">{dashboard.error}</span>
            <button
              type="button"
              onClick={() => void dashboard.refresh()}
              className="cursor-pointer border border-danger/40 px-2 py-1 font-mono text-[10px] uppercase tracking-wider text-danger transition-colors duration-150 hover:bg-danger/15"
            >
              Coba lagi
            </button>
          </div>
        )}

        {dashboard.message && (
          <div className="mb-3 flex items-center gap-3 border border-copper/40 bg-copper/10 px-3 py-2">
            <Led color="copper" pulse={dashboard.valvePending} />
            <span className="mr-auto font-mono text-[10px] uppercase tracking-wider text-copper-bright">
              {dashboard.message}
            </span>
            <button
              type="button"
              onClick={dashboard.dismissMessage}
              className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-dim hover:text-ink"
            >
              Tutup
            </button>
          </div>
        )}

        <SensorCards latest={latest} config={config} />

        {empty ? (
          <section className="surface mt-3 flex flex-col items-center gap-3 px-6 py-16 text-center">
            <span className="chip border-copper/40 text-copper-bright">
              <Led color="copper" pulse /> TANPA SINYAL
            </span>
            <h2 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
              Belum ada sampel telemetri
            </h2>
            <p className="max-w-sm text-xs leading-relaxed text-dim">
              Tidak ada data diterima dari {dashboard.device?.device_id ?? 'alat'}. Periksa koneksi
              broker atau muat ulang.
            </p>
            <button
              type="button"
              onClick={() => void dashboard.refresh()}
              className="inline-flex cursor-pointer items-center gap-1.5 border border-line bg-elevated px-2.5 py-1.5 font-mono text-[10px] uppercase tracking-wider text-ink hover:bg-raised"
            >
              <RefreshCw size={11} strokeWidth={1.75} aria-hidden />
              Muat ulang
            </button>
          </section>
        ) : (
          <div className="mt-3 grid gap-px border border-line bg-line lg:grid-cols-[7fr_3fr]">
            <div className="flex min-w-0 flex-col bg-surface">
              <nav className="flex border-b border-line" role="tablist" aria-label="Navigasi utama">
                {TABS.map((tab) => {
                  const active = activeTab === tab.id
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative flex cursor-pointer items-center gap-1.5 px-3 py-2 font-mono text-[10px] font-medium uppercase tracking-wider transition-colors duration-150 ${
                        active ? 'text-copper-bright' : 'text-dim hover:text-ink'
                      }`}
                    >
                      <tab.icon size={11} strokeWidth={1.75} aria-hidden />
                      {tab.label}
                      {active && <span aria-hidden className="absolute inset-x-0 bottom-0 h-[2px] bg-copper" />}
                    </button>
                  )
                })}
                <span className="ml-auto flex items-center gap-1.5 px-3 font-mono text-[9px] uppercase tracking-wider text-faint">
                  <Database size={10} strokeWidth={1.75} aria-hidden />
                  {dashboard.interval === 'raw' ? 'RAW 10 S' : `BUCKET ${dashboard.interval}`}
                </span>
              </nav>

              {activeTab === 'telemetry' && (
                <>
                  {firstLoad ? (
                    <ChartSkeleton />
                  ) : (
                    <Suspense fallback={<ChartSkeleton />}>
                      <TelemetryChart
                        history={history}
                        range={dashboard.range}
                        onRangeChange={dashboard.setRange}
                        coarsened={dashboard.coarsened}
                        interval={dashboard.interval}
                        onRefresh={() => void dashboard.refreshHistory()}
                        config={config}
                      />
                    </Suspense>
                  )}
                  {firstLoad ? <StripSkeleton /> : <ParameterStrip history={history} config={config} />}
                </>
              )}

              {activeTab === 'history' &&
                (firstLoad ? <TableSkeleton rows={10} /> : <DataTable history={history} />)}
            </div>

            <aside className="flex min-w-0 flex-col gap-px bg-line">
              <div className="flex-1 bg-surface">
                <ValvePanel
                  latest={latest}
                  config={config}
                  deviceOnline={dashboard.device?.online ?? false}
                  pending={dashboard.valvePending}
                  onCommand={handleValve}
                  lastChange={dashboard.lastValveChange}
                />
              </div>
              <div className="bg-surface">
                <DeviceSpecTable
                  device={dashboard.device}
                  latest={latest}
                  configVersion={dashboard.configVersion}
                  configStatus={dashboard.configStatus}
                />
              </div>
            </aside>
          </div>
        )}
      </main>

      <footer className="mx-auto max-w-[1440px] px-4 pb-4">
        <p className="border-t border-line pt-2.5 text-center font-mono text-[9px] uppercase tracking-wider text-faint">
          1 SAMPEL / 10 S · REACT + RECHARTS + SOCKET.IO ·{' '}
          {dashboard.realtimeState === 'live'
            ? 'LIVE'
            : dashboard.realtimeState === 'polling'
              ? 'POLLING 10 S'
              : 'MENYAMBUNG'}
        </p>
      </footer>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        config={config}
        latest={latest}
        feedback={dashboard.configFeedback}
        pending={dashboard.configPending}
        onSave={handleSaveConfig}
      />
    </div>
  )
}
