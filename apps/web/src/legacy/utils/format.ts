const pad2 = (n: number) => String(n).padStart(2, '0')

/** "HH:mm:ss" lokal. */
export function formatClock(tsSec: number): string {
  const d = new Date(tsSec * 1000)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

/** "dd MMM, HH:mm" lokal (format Indonesia). */
export function formatDateTime(tsSec: number): string {
  const d = new Date(tsSec * 1000)
  return `${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}, ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** "24 Nov 2026 14:35:12" lengkap. */
export function formatFullDateTime(tsSec: number): string {
  const d = new Date(tsSec * 1000)
  return `${d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })} ${formatClock(tsSec)}`
}

/** Label waktu relatif, mis. "3 menit lalu". */
export function formatRelative(tsSec: number, nowMs: number = Date.now()): string {
  const diffMs = Math.max(0, nowMs - tsSec * 1000)
  const sec = Math.floor(diffMs / 1000)
  if (sec < 60) return `${sec} detik lalu`
  const min = Math.floor(sec / 60)
  if (min < 60) return `${min} menit lalu`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} jam lalu`
  return `${Math.floor(hour / 24)} hari lalu`
}

/** "MM:SS" dari milidetik (untuk countdown). */
export function formatCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000))
  return `${pad2(Math.floor(totalSec / 60))}:${pad2(totalSec % 60)}`
}

export function formatTemp(v: number): string {
  return v.toFixed(1)
}

export function formatPh(v: number): string {
  return v.toFixed(2)
}

export function formatEtoh(v: number): string {
  return v.toFixed(0)
}

/** Menipiskan deret data agar tetap ≤ maxPoints (untuk render chart). */
export function downsample<T>(items: readonly T[], maxPoints: number): T[] {
  if (items.length <= maxPoints) return [...items]
  const step = items.length / maxPoints
  const out: T[] = []
  for (let i = 0; i < maxPoints; i++) {
    out.push(items[Math.min(items.length - 1, Math.floor(i * step))])
  }
  return out
}
