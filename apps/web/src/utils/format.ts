/** Utilitas format waktu & angka untuk kontrak backend (ISO-8601 UTC). */

const pad2 = (n: number): string => String(n).padStart(2, '0')

/** "14:35:02" waktu lokal dari ISO backend. */
export function formatClock(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '--:--:--'
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

/** "24 Nov, 14:35" waktu lokal. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** "24 Nov 2026 14:35:02" lengkap. */
export function formatFullDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })} ${formatClock(iso)}`
}

/** Label sumbu grafik: jam bila ≤24 jam, tanggal bila lebih. */
export function formatAxisTick(ms: number, spanSeconds: number): string {
  const d = new Date(ms)
  if (spanSeconds > 24 * 3600) {
    return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })
  }
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** "5 detik lalu" / "2 menit lalu" dari ISO. */
export function formatRelative(iso: string | null, nowMs: number = Date.now()): string {
  if (!iso) return 'belum pernah'
  const diff = nowMs - Date.parse(iso)
  if (!Number.isFinite(diff)) return '—'
  const sec = Math.max(0, Math.round(diff / 1000))
  if (sec < 60) return `${sec} detik lalu`
  const min = Math.round(sec / 60)
  if (min < 60) return `${min} menit lalu`
  const hour = Math.round(min / 60)
  if (hour < 24) return `${hour} jam lalu`
  return `${Math.round(hour / 24)} hari lalu`
}

/** Angka sensor; `null` → "--" (bukan 0). */
export function formatNumber(value: number | null, digits: number): string {
  if (value === null || !Number.isFinite(value)) return '--'
  return value.toFixed(digits)
}

/** Bytes → "161,8 KB" (heap ESP32). */
export function formatBytes(value: number | null): string {
  if (value === null) return '--'
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / (1024 * 1024)).toFixed(2)} MB`
}

/** Detik → "1 j 12 m" / "4 m 5 d". */
export function formatUptime(seconds: number | null): string {
  if (seconds === null) return '--'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  if (h > 0) return `${h} j ${m} m`
  if (m > 0) return `${m} m ${seconds % 60} d`
  return `${seconds} d`
}

/** Epoch detik → tanggal ringkas; null → "belum". */
export function formatEpoch(seconds: number | null): string {
  if (!seconds || seconds <= 0) return 'belum'
  return new Date(seconds * 1000).toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  })
}
