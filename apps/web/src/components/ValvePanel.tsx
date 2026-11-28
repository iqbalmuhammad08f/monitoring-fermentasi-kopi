import { useEffect, useState } from 'react'
import { ArrowDownToLine, ArrowUpFromLine, RotateCcw, TriangleAlert } from 'lucide-react'
import type { DeviceConfig, ReadingPoint, ValveAction, ValveChangedEvent } from '../types/api'
import { formatClock, formatNumber } from '../utils/format'
import { Led } from './ui/Led'

interface ValvePanelProps {
  latest: ReadingPoint | null
  config: DeviceConfig | null
  deviceOnline: boolean
  pending: boolean
  onCommand: (action: ValveAction, durationS?: number) => Promise<void>
  /** Alasan transisi terakhir, dari event `valve.changed` (bukan telemetry). */
  lastChange: ValveChangedEvent | null
}

interface ConfirmState {
  action: ValveAction
  title: string
  body: string
}

const REASON_TEXT: Record<string, string> = {
  above_open_threshold: 'alkohol melewati ambang buka',
  below_close_threshold: 'alkohol turun di bawah ambang tutup',
  max_open_reached: 'batas waktu buka tercapai',
  min_closed_guard: 'masa tunggu tutup belum lewat',
  manual_open: 'perintah manual buka',
  manual_close: 'perintah manual tutup',
  manual_timeout: 'durasi buka manual habis',
  manual_auto_expired: 'batas override manual tercapai',
  fallback_purge_start: 'purge cadangan (sensor MQ-3 tidak valid)',
  fallback_purge_end: 'purge cadangan selesai',
}

const ACTION_META: Record<ValveAction, ConfirmState> = {
  open: {
    action: 'open',
    title: 'Buka katup sekarang?',
    body: 'Katup akan dibuka dalam mode MANUAL. Alat menutupnya kembali setelah durasi buka maksimum tercapai atau setelah perintah Tutup/AUTO.',
  },
  close: {
    action: 'close',
    title: 'Tutup katup sekarang?',
    body: 'Katup akan ditutup dalam mode MANUAL. Otomasi alkohol tidak berlaku sampai mode AUTO diaktifkan kembali.',
  },
  auto: {
    action: 'auto',
    title: 'Kembalikan ke mode AUTO?',
    body: 'Alat akan mengendalikan katup sendiri berdasarkan ambang alkohol dan purge cadangan. Override manual dibatalkan.',
  },
}

/**
 * Panel katup (PRD §7.4) — pengganti panel siklus 5 menit.
 *
 * Sumber kebenaran state adalah `valve.state` + `valve.mode` dari telemetry
 * terakhir. Backend tidak menghitung ulang keputusan katup (CONVENTIONS §5),
 * jadi panel ini tidak boleh menyimpulkan sendiri.
 */
export function ValvePanel({
  latest,
  config,
  deviceOnline,
  pending,
  onCommand,
  lastChange,
}: ValvePanelProps) {
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)
  const [error, setError] = useState<string | null>(null)

  const valve = latest?.valve ?? { state: null, mode: null }
  const mode = valve.mode === 'manual' ? 'MANUAL' : 'AUTO'
  const position = valve.state === 'open' ? 'OPEN' : valve.state === 'closed' ? 'CLOSED' : '—'
  const isOpen = valve.state === 'open'
  const manualMode = valve.mode === 'manual'

  const ethanol = latest?.sensors.ethanol_mg_l ?? null
  const openThreshold = config?.valve.open_threshold ?? null
  const closeThreshold = config?.valve.close_threshold ?? null
  const maxOpenS = config?.valve.max_open_s ?? null
  const manualMaxMin = config?.valve.manual_override_max_min ?? null

  // Hitung ulang sisa waktu manual di UI supaya countdown tidak bergantung
  // pada event (backend tidak mengirim countdown).
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [])

  const disabled = !deviceOnline || pending
  const disabledReason = !deviceOnline
    ? 'Alat offline — perintah katup tidak dapat dikirim'
    : pending
      ? 'Menunggu konfirmasi alat…'
      : ''

  const run = async (action: ValveAction): Promise<void> => {
    setConfirm(null)
    setError(null)
    try {
      await onCommand(action, action === 'open' ? (maxOpenS ?? undefined) : undefined)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Perintah gagal')
    }
  }

  return (
    <section className="flex h-full flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <h2 className="mr-auto font-mono text-[10px] font-semibold uppercase tracking-wider text-ink">
          Kontrol Katup
        </h2>
        <span className={`chip ${manualMode ? 'border-warn/40 text-warn' : 'border-copper/40 text-copper-bright'}`}>
          <Led color={manualMode ? 'warn' : 'copper'} />
          {mode}
        </span>
        <span className={`chip ${isOpen ? 'border-info/40 text-info' : 'border-line-strong text-dim'}`}>
          <Led color={isOpen ? 'info' : 'off'} pulse={isOpen} />
          {position}
        </span>
      </header>

      <div className="flex flex-col gap-2 px-3 py-2.5">
        {/* Posisi besar + alasan transisi terakhir */}
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[9px] uppercase tracking-wider text-faint">Posisi saat ini</p>
            <p
              className={`font-mono text-[27px] font-semibold leading-none tracking-tight ${
                isOpen ? 'text-info' : 'text-ink'
              }`}
            >
              {position}
            </p>
          </div>
          <dl className="text-right font-mono text-[9px] uppercase tracking-wider">
            <dt className="text-faint">Alkohol</dt>
            <dd className="mt-0.5 text-[12px] tabular-nums text-ink/90">
              {formatNumber(ethanol, 2)} <span className="text-[9px] text-dim">mg/L</span>
            </dd>
          </dl>
        </div>

        {/* Alasan terakhir: dari event valve.changed, lebih jujur daripada
            menyimpulkan dari telemetry yang hanya membawa state. */}
        <p className="border-t border-line pt-2 font-mono text-[9px] uppercase leading-relaxed tracking-wider text-faint">
          {lastChange ? (
            <>
              <span className="text-dim">{formatClock(lastChange.at)}</span>{' '}
              {lastChange.reason ? (REASON_TEXT[lastChange.reason] ?? lastChange.reason) : 'transisi'}{' '}
              → <span className="text-ink/90">{lastChange.to ?? '?'}</span>
              {lastChange.trigger_value !== null && lastChange.trigger_value !== undefined && (
                <span className="text-dim"> ({lastChange.trigger_value.toFixed(2)} mg/L)</span>
              )}
            </>
          ) : latest ? (
            'Belum ada transisi tercatat pada sesi ini.'
          ) : (
            'Menunggu data alat.'
          )}
        </p>

        {/* Ambang aktif, dibaca dari config alat */}
        <dl className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-line pt-2 font-mono text-[9px] uppercase tracking-wider">
          <div className="flex justify-between gap-2">
            <dt className="text-faint">Buka ≥</dt>
            <dd className="tabular-nums text-ink/90">{formatNumber(openThreshold, 2)} mg/L</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-faint">Tutup ≤</dt>
            <dd className="tabular-nums text-ink/90">{formatNumber(closeThreshold, 2)} mg/L</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-faint">Maks buka</dt>
            <dd className="tabular-nums text-ink/90">{maxOpenS ?? '--'} s</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-faint">Manual</dt>
            <dd className="tabular-nums text-ink/90">{manualMaxMin ?? '--'} m</dd>
          </div>
        </dl>

        {/* Tombol aksi */}
        <div className="grid grid-cols-3 gap-1.5 pt-1">
          <button
            type="button"
            disabled={disabled || isOpen}
            title={disabled ? disabledReason : isOpen ? 'Katup sudah terbuka' : 'Buka katup (manual)'}
            onClick={() => setConfirm(ACTION_META.open)}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 border border-info/40 bg-info/10 px-2 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-info transition-colors duration-150 hover:bg-info/15 active:bg-info/20 disabled:cursor-not-allowed disabled:border-line disabled:bg-elevated disabled:text-faint"
          >
            <ArrowUpFromLine size={11} strokeWidth={1.75} aria-hidden />
            Buka
          </button>
          <button
            type="button"
            disabled={disabled || (!isOpen && mode === 'AUTO')}
            title={disabled ? disabledReason : !isOpen && mode === 'AUTO' ? 'Katup sudah tertutup' : 'Tutup katup (manual)'}
            onClick={() => setConfirm(ACTION_META.close)}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 border border-copper/40 bg-copper/10 px-2 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-copper-bright transition-colors duration-150 hover:bg-copper/15 active:bg-copper/20 disabled:cursor-not-allowed disabled:border-line disabled:bg-elevated disabled:text-faint"
          >
            <ArrowDownToLine size={11} strokeWidth={1.75} aria-hidden />
            Tutup
          </button>
          <button
            type="button"
            disabled={disabled || !manualMode}
            title={disabled ? disabledReason : !manualMode ? 'Sudah dalam mode AUTO' : 'Kembalikan ke AUTO'}
            onClick={() => setConfirm(ACTION_META.auto)}
            className="inline-flex cursor-pointer items-center justify-center gap-1.5 border border-line bg-elevated px-2 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-dim transition-colors duration-150 hover:text-ink active:bg-raised disabled:cursor-not-allowed disabled:text-faint"
          >
            <RotateCcw size={11} strokeWidth={1.75} aria-hidden />
            AUTO
          </button>
        </div>

        {pending && (
          <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-warn">
            <Led color="warn" pulse /> Menunggu konfirmasi alat…
          </p>
        )}
        {!deviceOnline && (
          <p className="flex items-center gap-1.5 font-mono text-[9px] uppercase tracking-wider text-danger">
            <Led color="danger" /> Tombol dinonaktifkan: alat offline
          </p>
        )}
        {error && (
          <p className="flex items-start gap-1.5 border border-danger/40 bg-danger/10 px-2 py-1 font-mono text-[9px] leading-relaxed text-danger">
            <TriangleAlert size={11} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
            {error}
          </p>
        )}
      </div>

      {confirm && (
        <ConfirmDialog
          state={confirm}
          onCancel={() => setConfirm(null)}
          onConfirm={() => void run(confirm.action)}
        />
      )}
    </section>
  )
}

function ConfirmDialog({
  state,
  onCancel,
  onConfirm,
}: {
  state: ConfirmState
  onCancel: () => void
  onConfirm: () => void
}) {
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-canvas/80 px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="valve-confirm-title"
    >
      <div className="w-full max-w-sm border border-line-strong bg-surface p-4">
        <h3
          id="valve-confirm-title"
          className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink"
        >
          {state.title}
        </h3>
        <p className="mt-2 text-[11px] leading-relaxed text-dim">{state.body}</p>
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="cursor-pointer border border-line bg-elevated px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-dim hover:text-ink"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="cursor-pointer border border-copper/50 bg-copper/15 px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-copper-bright hover:bg-copper/20"
          >
            Kirim perintah
          </button>
        </div>
      </div>
    </div>
  )
}
