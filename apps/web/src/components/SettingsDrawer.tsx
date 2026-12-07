import { useMemo, useState } from 'react'
import { TriangleAlert, X } from 'lucide-react'
import type {
  ConfigFeedback,
} from '../hooks/useDashboard'
import type { ConfigPatch, DeviceConfig, ReadingPoint } from '../types/api'
import { formatEpoch, formatNumber } from '../utils/format'
import { mq3VoltageState } from '../utils/mq3'
import { Led } from './ui/Led'

interface SettingsDrawerProps {
  open: boolean
  onClose: () => void
  config: DeviceConfig | null
  latest: ReadingPoint | null
  feedback: ConfigFeedback | null
  pending: boolean
  onSave: (patch: ConfigPatch) => Promise<void>
}

/** Field angka dengan state lokal berbentuk string agar input kosong sah. */
interface NumberFieldProps {
  label: string
  value: number | null
  onChange: (value: number | null) => void
  step?: number
  min?: number
  max?: number
  unit?: string
  hint?: string
  disabled?: boolean
}

function NumberField({ label, value, onChange, step = 1, min, max, unit, hint, disabled }: NumberFieldProps) {
  // Nilai awal diambil sekali; form di-remount saat config aktif berubah versi,
  // jadi tidak perlu menyinkronkan lewat efek (menghindari render berantai).
  const [text, setText] = useState(value === null ? '' : String(value))

  return (
    <label className="flex flex-col gap-0.5">
      <span className="font-mono text-[9px] uppercase tracking-wider text-faint">{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="number"
          inputMode="decimal"
          value={text}
          step={step}
          min={min}
          max={max}
          disabled={disabled}
          onChange={(event) => {
            const raw = event.target.value
            setText(raw)
            if (raw === '') {
              onChange(null)
              return
            }
            const parsed = Number(raw)
            onChange(Number.isFinite(parsed) ? parsed : null)
          }}
          className="w-full border border-line bg-canvas px-1.5 py-1 font-mono text-[11px] tabular-nums text-ink outline-none focus:border-copper disabled:text-faint"
        />
        {unit && <span className="shrink-0 font-mono text-[9px] text-faint">{unit}</span>}
      </span>
      {hint && <span className="font-mono text-[8px] uppercase tracking-wide text-faint">{hint}</span>}
    </label>
  )
}

interface FormState {
  v1: number | null
  ph1: number | null
  v2: number | null
  ph2: number | null
  /** Mode kalibrasi satu titik (buffer pH 7); V2 diturunkan dari slope. */
  singlePoint: boolean
  /** Slope asumsi V/pH untuk mode satu titik. */
  slope: number | null
  r0_kohm: number | null
  rl_kohm: number | null
  vcc: number | null
  thresholds: Record<string, number | null>
  valve: Record<string, number | null>
  purgeEnabled: boolean
  purgeInterval: number | null
  purgeDuration: number | null
}

/** Slope default: titik tengah rentang wajar probe 0,15–0,22 V/pH. */
const DEFAULT_SLOPE = 0.179

/** Lebar pH untuk titik kedua turunan (7,00 → 6,00 pada slope 0,179). */
const DERIVED_PH_SPAN = 1.0

/**
 * Titik kedua turunan dari satu titik (buffer pH 7) + slope asumsi.
 * V2 dihitung ke arah pH LEBIH RENDAH (V naik saat pH turun), jadi
 * `V2 = V1 + slope * span`. Nilai ini bukan hasil ukur; hanya menjaga
 * kontrak dua titik yang dipakai firmware dan backend.
 */
function deriveSecondPoint(
  v1: number | null,
  ph1: number | null,
  slope: number | null,
): { v2: number; ph2: number } | null {
  if (v1 === null || ph1 === null || slope === null) return null
  if (!(slope > 0) || !(ph1 - DERIVED_PH_SPAN >= 0)) return null
  return {
    v2: Number((v1 + slope * DERIVED_PH_SPAN).toFixed(4)),
    ph2: Number((ph1 - DERIVED_PH_SPAN).toFixed(2)),
  }
}

function slopeFromConfig(config: DeviceConfig): number {
  const { v1, v2, ph1, ph2 } = config.calibration.ph
  if (v1 === null || v2 === null || ph1 === null || ph2 === null) return DEFAULT_SLOPE
  const dph = Math.abs(ph1 - ph2)
  if (dph < 0.01) return DEFAULT_SLOPE
  const slope = Math.abs(v1 - v2) / dph
  // Config lama (dua buffer asli) tetap ditampilkan apa adanya.
  return Number.isFinite(slope) ? slope : DEFAULT_SLOPE
}

/**
 * Mode satu titik dikenali dari konfigurasi yang disimpan: titik 1 di pH 7 dan
 * titik 2 tepat 1 pH di bawahnya (bentuk yang dihasilkan drawer ini).
 */
function isSinglePointConfig(config: DeviceConfig): boolean {
  const { v1, v2, ph1, ph2 } = config.calibration.ph
  if (v1 === null || v2 === null || ph1 === null || ph2 === null) return false
  return Math.abs(ph1 - 7) < 0.005 && Math.abs(ph1 - ph2 - DERIVED_PH_SPAN) < 0.005 && v2 > v1
}

function stateFromConfig(config: DeviceConfig): FormState {
  return {
    v1: config.calibration.ph.v1,
    ph1: config.calibration.ph.ph1,
    v2: config.calibration.ph.v2,
    ph2: config.calibration.ph.ph2,
    singlePoint: isSinglePointConfig(config),
    slope: slopeFromConfig(config),
    r0_kohm: config.calibration.mq3.r0_kohm,
    rl_kohm: config.calibration.mq3.rl_kohm,
    vcc: config.calibration.mq3.vcc,
    thresholds: { ...config.thresholds },
    valve: {
      open_threshold: config.valve.open_threshold,
      close_threshold: config.valve.close_threshold,
      open_confirm_samples: config.valve.open_confirm_samples,
      close_confirm_samples: config.valve.close_confirm_samples,
      max_open_s: config.valve.max_open_s,
      min_closed_s: config.valve.min_closed_s,
      manual_override_max_min: config.valve.manual_override_max_min,
    },
    purgeEnabled: config.valve.fallback_purge.enabled,
    purgeInterval: config.valve.fallback_purge.interval_s,
    purgeDuration: config.valve.fallback_purge.duration_s,
  }
}

const THRESHOLD_FIELDS: { key: string; label: string; unit: string; step: number }[] = [
  { key: 'suhu_must_min', label: 'Suhu must min', unit: '°C', step: 0.1 },
  { key: 'suhu_must_max', label: 'Suhu must max', unit: '°C', step: 0.1 },
  { key: 'suhu_udara_min', label: 'Suhu udara min', unit: '°C', step: 0.1 },
  { key: 'suhu_udara_max', label: 'Suhu udara max', unit: '°C', step: 0.1 },
  { key: 'kelembaban_min', label: 'RH min', unit: '%', step: 1 },
  { key: 'kelembaban_max', label: 'RH max', unit: '%', step: 1 },
  { key: 'ph_min', label: 'pH min', unit: 'pH', step: 0.1 },
  { key: 'ph_max', label: 'pH max', unit: 'pH', step: 0.1 },
  { key: 'ethanol_high', label: 'Alkohol tinggi', unit: 'mg/L', step: 0.1 },
]

/** Warna teks status tegangan MQ-3 (lihat `utils/mq3.ts`). */
const MQ3_LEVEL_TEXT: Record<'ok' | 'warn' | 'danger', string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
}

/**
 * Drawer pengaturan (PRD §7.3).
 *
 * Semua nilai awal dibaca dari config AKTIF alat (bukan konstanta lokal).
 * Simpan mengirim patch PARSIAL ke `PUT /api/config`; backend melakukan merge,
 * validasi cermin firmware, lalu menunggu `config/ack`. Status akhir
 * (applied/rejected + alasan) ditampilkan di sini.
 */
export function SettingsDrawer(props: SettingsDrawerProps) {
  // Drawer hanya dirender saat terbuka DAN config sudah ada. Form di-mount
  // ulang lewat `key` saat versi config berubah, sehingga nilainya selalu
  // berasal dari config aktif alat tanpa efek penyelarasan.
  if (!props.open || !props.config) return null
  return <SettingsForm key={props.config.version} {...props} config={props.config} />
}

function SettingsForm({
  onClose,
  config,
  latest,
  feedback,
  pending,
  onSave,
}: SettingsDrawerProps & { config: DeviceConfig }) {
  const [form, setForm] = useState<FormState>(() => stateFromConfig(config))
  // Nilai live tegangan A2/A3 untuk membantu kalibrasi.
  const phV = latest?.raw.ph_v ?? null
  const mq3V = latest?.raw.mq3_v ?? null
  // Validasi memakai Vcc dari form (bisa diubah pengguna), bukan konstanta.
  const mq3State = mq3VoltageState(mq3V, form.vcc)

  // Titik yang benar-benar akan dikirim: mode satu titik menurunkan V2/pH2.
  const derived = deriveSecondPoint(form.v1, form.ph1, form.slope)
  const displayV1 = form.v1 ?? 0
  const displayV2 = form.singlePoint ? (derived?.v2 ?? 0) : (form.v2 ?? 0)
  // pH hitung memakai titik yang akan dikirim, bukan sisa form mode lain.
  const displayPh = useMemo(() => {
    if (phV === null || form.v1 === null || form.ph1 === null) return null
    const v2 = form.singlePoint ? derived?.v2 : form.v2
    const ph2 = form.singlePoint ? derived?.ph2 : form.ph2
    if (v2 === null || v2 === undefined || ph2 === null || ph2 === undefined) return null
    const dv = form.v1 - v2
    if (Math.abs(dv) < 0.05) return null
    return form.ph1 + ((form.v1 - phV) * (ph2 - form.ph1)) / dv
  }, [phV, form.v1, form.ph1, form.singlePoint, derived?.v2, derived?.ph2, form.v2, form.ph2])

  if (!open) return null

  const update = (patch: Partial<FormState>): void => {
    setForm((current) => ({ ...current, ...patch }))
  }
  const setThreshold = (key: string, value: number | null): void => {
    setForm((current) => ({ ...current, thresholds: { ...current.thresholds, [key]: value } }))
  }
  const setValve = (key: string, value: number | null): void => {
    setForm((current) => ({ ...current, valve: { ...current.valve, [key]: value } }))
  }

  const submit = async (): Promise<void> => {
    // Kalibrasi satu titik (buffer pH 7): titik 2 diturunkan dari slope asumsi
    // agar tetap memenuhi kontrak dua titik di firmware/backend. Titik 2 ini
    // bukan hasil ukur — lihat peringatan di section pH.
    const derived = deriveSecondPoint(form.v1, form.ph1, form.slope)
    const phV1 = form.v1
    const phPh1 = form.ph1
    const phV2 = form.singlePoint ? derived?.v2 ?? null : form.v2
    const phPh2 = form.singlePoint ? derived?.ph2 ?? null : form.ph2
    // Hanya kirim field yang benar-benar diisi; null berarti "kosongkan"
    // untuk kalibrasi pH (dua titik wajib) dan r0_kohm.
    const patch: ConfigPatch = {
      calibration: {
        ph: {
          v1: phV1,
          ph1: phPh1,
          v2: phV2,
          ph2: phPh2,
          // Waktu kalibrasi dicatat saat pengguna benar-benar mengubah dua titik.
          calibrated_at: Math.floor(Date.now() / 1000),
        },
        mq3: {
          r0_kohm: form.r0_kohm,
          rl_kohm: form.rl_kohm ?? undefined,
          vcc: form.vcc ?? undefined,
        },
      },
      thresholds: cleanNumbers(form.thresholds),
      valve: {
        ...cleanNumbers(form.valve),
        fallback_purge: {
          enabled: form.purgeEnabled,
          interval_s: form.purgeInterval ?? undefined,
          duration_s: form.purgeDuration ?? undefined,
        },
      },
    }
    await onSave(patch)
  }

  const r0Missing = form.r0_kohm === null || form.r0_kohm === undefined

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-canvas/70" role="dialog" aria-modal="true" aria-labelledby="settings-title">
      <button type="button" aria-label="Tutup pengaturan" onClick={onClose} className="flex-1 cursor-default" />
      <aside className="scrollbar-slim flex h-full w-full max-w-[520px] flex-col overflow-y-auto border-l border-line bg-surface">
        <header className="sticky top-0 z-10 flex items-center gap-2 border-b border-line bg-surface px-4 py-2.5">
          <h2 id="settings-title" className="mr-auto font-mono text-[11px] font-semibold uppercase tracking-wider text-ink">
            Pengaturan Alat
          </h2>
          <span className="font-mono text-[9px] uppercase tracking-wider text-faint">
            CONFIG v{config?.version ?? '—'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="grid h-6 w-6 cursor-pointer place-items-center border border-line bg-elevated text-dim hover:text-ink"
          >
            <X size={12} strokeWidth={1.75} aria-hidden />
          </button>
        </header>

        <div className="flex flex-col gap-4 p-4">
            {feedback && (
              <p
                className={`flex items-start gap-2 border px-2.5 py-2 font-mono text-[10px] leading-relaxed ${
                  feedback.status === 'applied'
                    ? 'border-ok/40 bg-ok/10 text-ok'
                    : feedback.status === 'rejected'
                      ? 'border-danger/40 bg-danger/10 text-danger'
                      : 'border-line-strong bg-elevated text-dim'
                }`}
                role="status"
              >
                <Led
                  color={feedback.status === 'applied' ? 'ok' : feedback.status === 'rejected' ? 'danger' : 'off'}
                  pulse={feedback.status === 'pending'}
                />
                <span className="min-w-0">
                  {feedback.message}
                  {feedback.reason && <span className="mt-1 block text-[9px] opacity-80">{feedback.reason}</span>}
                  {feedback.details && feedback.details.length > 0 && (
                    <ul className="mt-1 space-y-0.5 text-[9px] opacity-80">
                      {feedback.details.slice(0, 4).map((detail) => (
                        <li key={`${detail.field}-${detail.issue}`}>
                          <code className="text-ink/80">{detail.field}</code> — {detail.issue}
                        </li>
                      ))}
                    </ul>
                  )}
                </span>
              </p>
            )}

            {r0Missing && (
              <p className="flex items-start gap-2 border border-warn/40 bg-warn/10 px-2.5 py-2 font-mono text-[10px] leading-relaxed text-warn">
                <TriangleAlert size={12} strokeWidth={1.75} className="mt-0.5 shrink-0" aria-hidden />
                R0 MQ-3 kosong — otomasi alkohol nonaktif, hanya purge cadangan yang berjalan.
              </p>
            )}

            {/* ------------------------------------------------ Kalibrasi pH */}
            <section className="elevated">
              <SectionHeader title="Kalibrasi pH" />
              <div className="flex items-center gap-2 border-b border-line px-3 py-2">
                <label className="flex cursor-pointer items-center gap-2 font-mono text-[9px] uppercase tracking-wider text-dim">
                  <input
                    type="checkbox"
                    checked={form.singlePoint}
                    onChange={(e) => update({ singlePoint: e.target.checked })}
                    className="h-3 w-3 cursor-pointer accent-copper"
                  />
                  Satu titik (buffer pH 7)
                </label>
                <span className="ml-auto font-mono text-[8px] uppercase tracking-wide text-faint">
                  {form.singlePoint ? 'V2 diturunkan' : '2 titik asli'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 px-3 py-2.5">
                <NumberField label="V1 (buffer 1)" value={form.v1} step={0.001} unit="V" onChange={(v) => update({ v1: v })} />
                <NumberField label="pH1" value={form.ph1} step={0.01} unit="pH" onChange={(v) => update({ ph1: v })} />
                {form.singlePoint ? (
                  <>
                    <NumberField label="Slope asumsi" value={form.slope} step={0.001} unit="V/pH" onChange={(v) => update({ slope: v })} />
                    <div className="flex flex-col justify-center font-mono text-[9px] uppercase tracking-wider text-faint">
                      <span>V2 turunan</span>
                      <span className="tabular-nums text-dim">
                        {formatNumber(derived?.v2 ?? null, 4)} V @ pH {formatNumber(derived?.ph2 ?? null, 2)}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <NumberField label="V2 (buffer 2)" value={form.v2} step={0.001} unit="V" onChange={(v) => update({ v2: v })} />
                    <NumberField label="pH2" value={form.ph2} step={0.01} unit="pH" onChange={(v) => update({ ph2: v })} />
                  </>
                )}
              </div>
              <dl className="grid grid-cols-2 gap-2 border-t border-line px-3 py-2 font-mono text-[9px] uppercase tracking-wider">
                <div className="flex justify-between gap-2">
                  <dt className="text-faint">A2 live</dt>
                  <dd className="tabular-nums text-copper-bright">{formatNumber(phV, 4)} V</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-faint">pH hitung</dt>
                  <dd className="tabular-nums text-ink/90">{formatNumber(displayPh, 2)}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-faint">|V1−V2|</dt>
                  <dd className="tabular-nums text-dim">
                    {formatNumber(Math.abs(displayV1 - displayV2), 3)} V
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-faint">Terakhir</dt>
                  <dd className="text-dim">{formatEpoch(config?.calibration.ph.calibrated_at ?? null)}</dd>
                </div>
              </dl>
              <p className="border-t border-line px-3 py-1.5 font-mono text-[8px] uppercase leading-relaxed tracking-wide text-faint">
                {form.singlePoint
                  ? 'Celup probe di buffer pH 7, tunggu 30–60 s, catat A2. V2 & pH2 dihitung dari slope asumsi — akurasi absolut bergantung pada slope itu.'
                  : 'Celup probe di buffer, tunggu 30–60 s, catat A2. Dua titik wajib; |V1−V2| harus 0,05–3,0 V.'}
              </p>
            </section>

            {/* ------------------------------------------------------ MQ-3 */}
            <section className="elevated">
              <SectionHeader title="MQ-3 (estimasi alkohol)" />
              <div className="grid grid-cols-3 gap-2 px-3 py-2.5">
                <NumberField label="R0" value={form.r0_kohm} step={0.1} unit="kΩ" onChange={(v) => update({ r0_kohm: v })} />
                <NumberField label="RL" value={form.rl_kohm} step={0.1} unit="kΩ" onChange={(v) => update({ rl_kohm: v })} />
                <NumberField label="Vcc" value={form.vcc} step={0.1} unit="V" onChange={(v) => update({ vcc: v })} />
              </div>
              <dl className="grid grid-cols-2 gap-2 border-t border-line px-3 py-2 font-mono text-[9px] uppercase tracking-wider">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-faint">A3 live</dt>
                  <dd className={`flex items-center gap-1.5 tabular-nums ${MQ3_LEVEL_TEXT[mq3State.level]}`}>
                    <Led color={mq3State.level === 'ok' ? 'ok' : mq3State.level} />
                    {formatNumber(mq3V, 4)} V
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-faint">Kalibrasi</dt>
                  <dd className="text-dim">{formatEpoch(config?.calibration.mq3.calibrated_at ?? null)}</dd>
                </div>
                <div className="col-span-2 flex justify-between gap-2 border-t border-line pt-1.5">
                  <dt className="text-faint">Status sinyal</dt>
                  <dd className={MQ3_LEVEL_TEXT[mq3State.level]}>{mq3State.label}</dd>
                </div>
              </dl>
              {mq3State.hint ? (
                <p
                  className={`flex items-start gap-2 border-t px-3 py-1.5 font-mono text-[8px] uppercase leading-relaxed tracking-wide ${
                    mq3State.level === 'danger'
                      ? 'border-danger/40 bg-danger/10 text-danger'
                      : 'border-warn/40 bg-warn/10 text-warn'
                  }`}
                >
                  <TriangleAlert className="mt-px size-3 shrink-0" aria-hidden />
                  {mq3State.hint}
                </p>
              ) : null}
              <p className="border-t border-line px-3 py-1.5 font-mono text-[8px] uppercase leading-relaxed tracking-wide text-faint">
                R0 kosong = otomasi alkohol nonaktif (purge cadangan tetap jalan). Estimasi tidak selektif.
              </p>
            </section>

            {/* ---------------------------------------------------- Ambang */}
            <section className="elevated">
              <SectionHeader title="Ambang Sensor" />
              <div className="grid grid-cols-2 gap-2 px-3 py-2.5">
                {THRESHOLD_FIELDS.map((field) => (
                  <NumberField
                    key={field.key}
                    label={field.label}
                    value={form.thresholds[field.key] ?? null}
                    step={field.step}
                    unit={field.unit}
                    onChange={(v) => setThreshold(field.key, v)}
                  />
                ))}
              </div>
            </section>

            {/* ------------------------------------------ Parameter katup */}
            <section className="elevated">
              <SectionHeader title="Parameter Katup" />
              <div className="grid grid-cols-2 gap-2 px-3 py-2.5">
                <NumberField label="Ambang buka" value={form.valve.open_threshold} step={0.05} unit="mg/L" onChange={(v) => setValve('open_threshold', v)} />
                <NumberField label="Ambang tutup" value={form.valve.close_threshold} step={0.05} unit="mg/L" onChange={(v) => setValve('close_threshold', v)} />
                <NumberField label="Konfirmasi buka" value={form.valve.open_confirm_samples} step={1} unit="sampel" onChange={(v) => setValve('open_confirm_samples', v)} />
                <NumberField label="Konfirmasi tutup" value={form.valve.close_confirm_samples} step={1} unit="sampel" onChange={(v) => setValve('close_confirm_samples', v)} />
                <NumberField label="Maks buka" value={form.valve.max_open_s} step={1} unit="s" onChange={(v) => setValve('max_open_s', v)} />
                <NumberField label="Min tutup" value={form.valve.min_closed_s} step={1} unit="s" onChange={(v) => setValve('min_closed_s', v)} />
                <NumberField label="Override manual" value={form.valve.manual_override_max_min} step={1} unit="menit" onChange={(v) => setValve('manual_override_max_min', v)} />
              </div>

              <div className="border-t border-line px-3 py-2.5">
                <label className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-wider text-dim">
                  <input
                    type="checkbox"
                    checked={form.purgeEnabled}
                    onChange={(event) => update({ purgeEnabled: event.target.checked })}
                    className="h-3 w-3 accent-[#c97b4a]"
                  />
                  Purge cadangan
                </label>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <NumberField label="Interval purge" value={form.purgeInterval} step={10} unit="s" onChange={(v) => update({ purgeInterval: v })} />
                  <NumberField label="Durasi purge" value={form.purgeDuration} step={1} unit="s" onChange={(v) => update({ purgeDuration: v })} />
                </div>
              </div>
            </section>

            <p className="font-mono text-[8px] uppercase leading-relaxed tracking-wide text-faint">
              Nilai divalidasi backend dengan aturan yang sama seperti firmware: 0 &lt; ambang tutup &lt; ambang buka,
              maks buka/min tutup ≥ 10 s, durasi purge ≤ maks buka.
            </p>

            <div className="sticky bottom-0 flex gap-2 border-t border-line bg-surface py-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 cursor-pointer border border-line bg-elevated px-3 py-1.5 font-mono text-[10px] uppercase tracking-wider text-dim hover:text-ink"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={pending}
                onClick={() => {
                  // `onSave` sudah menampilkan feedback; di sini cukup menelan
                  // rejection agar tidak menjadi unhandled promise di console.
                  void submit().catch(() => undefined)
                }}
                className="flex-1 cursor-pointer border border-copper/50 bg-copper/15 px-3 py-1.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-copper-bright hover:bg-copper/20 disabled:cursor-not-allowed disabled:border-line disabled:bg-elevated disabled:text-faint"
              >
                {pending ? 'Menunggu alat…' : 'Simpan & kirim'}
              </button>
            </div>
        </div>
      </aside>
    </div>
  )
}

function SectionHeader({ title }: { title: string }) {
  return (
    <header className="border-b border-line px-3 py-1.5">
      <h3 className="font-mono text-[9px] font-semibold uppercase tracking-wider text-ink">{title}</h3>
    </header>
  )
}

/** Buang nilai null agar tidak menimpa config alat dengan "kosong". */
function cleanNumbers(input: Record<string, number | null>): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [key, value] of Object.entries(input)) {
    if (value !== null && Number.isFinite(value)) out[key] = value
  }
  return out
}
