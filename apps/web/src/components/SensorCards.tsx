import type { DeviceConfig, ReadingPoint } from '../types/api'
import { formatNumber } from '../utils/format'
import { evaluateThreshold, SENSORS, type ThresholdLevel } from '../utils/thresholds'
import { Led } from './ui/Led'

const LEVEL_TEXT: Record<ThresholdLevel, string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  danger: 'text-danger',
}

interface SensorCardsProps {
  latest: ReadingPoint | null
  config: DeviceConfig | null
}

/**
 * Lima kartu sensor (PRD §7.2).
 *
 * - `null` tampil "--" + label "sensor tidak terbaca", BUKAN 0 (nilai null
 *   berarti sensor gagal/belum terkalibrasi, lihat CONVENTIONS §10).
 * - Nilai di luar ambang disorot kuning/merah memakai ambang dari config
 *   backend, bukan konstanta lokal.
 * - Ini sorotan, bukan alarm: tidak ada acknowledge maupun riwayat alarm.
 */
export function SensorCards({ latest, config }: SensorCardsProps) {
  return (
    <section className="grid grid-cols-2 gap-px bg-line lg:grid-cols-5">
      {SENSORS.map((meta, index) => {
        const value = latest?.sensors[meta.key] ?? null
        const threshold = evaluateThreshold(meta.key, value, config?.thresholds)
        const missing = value === null
        const borderTone =
          threshold.level === 'danger'
            ? 'border-danger/50'
            : threshold.level === 'warn'
              ? 'border-warn/40'
              : 'border-line'

        return (
          <article
            key={meta.key}
            className={`relative flex flex-col bg-surface px-3 py-3 ${borderTone} ${
              // Lima kartu dalam grid 2 kolom menyisakan satu sel kosong;
              // kartu terakhir dibiarkan melebar agar tidak ada lubang.
              index === SENSORS.length - 1 ? 'col-span-2 lg:col-span-1' : ''
            }`}
            title={
              missing
                ? 'Sensor tidak mengirim nilai pada sampel terakhir'
                : `Ambang: ${thresholdLabel(meta.key, config)}`
            }
          >
            <div className="flex items-start justify-between gap-2">
              <p className="font-mono text-[9px] font-semibold uppercase tracking-wider text-faint">
                {meta.label}
              </p>
              <Led
                color={missing ? 'warn' : threshold.level === 'ok' ? 'ok' : threshold.level}
                pulse={missing}
              />
            </div>

            <p className="mt-1.5 font-mono text-[24px] font-semibold leading-none tracking-tight tabular-nums text-ink">
              {formatNumber(value, meta.digits)}
              <span className="ml-1 text-[10px] font-normal text-dim">{meta.unit}</span>
            </p>

            <p
              className={`mt-2 font-mono text-[9px] uppercase tracking-wider ${
                missing ? 'text-warn' : LEVEL_TEXT[threshold.level]
              }`}
            >
              {missing
                ? 'sensor tidak terbaca'
                : threshold.level === 'ok'
                  ? 'dalam ambang'
                  : threshold.label}
            </p>
          </article>
        )
      })}
    </section>
  )
}

function thresholdLabel(
  key: (typeof SENSORS)[number]['key'],
  config: DeviceConfig | null,
): string {
  const meta = SENSORS.find((s) => s.key === key)
  if (!meta || !config) return '—'
  const min = meta.minKey ? config.thresholds[meta.minKey] : null
  const max = meta.maxKey ? config.thresholds[meta.maxKey] : null
  if (min !== null && max !== null) return `${min}…${max} ${meta.unit}`
  if (max !== null) return `≤ ${max} ${meta.unit}`
  if (min !== null) return `≥ ${min} ${meta.unit}`
  return '—'
}
