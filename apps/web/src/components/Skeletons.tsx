/**
 * Primitif skeleton untuk loading state — menyatu dengan surface layering,
 * tanpa teks "Loading..." polos.
 */

export function SkeletonLine({ className = '' }: { className?: string }) {
  return <div className={`skeleton h-2.5 ${className}`} aria-hidden />
}

export function SkeletonBlock({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden />
}

/** Skeleton area plot grafik telemetri. */
export function ChartSkeleton() {
  return (
    <div className="p-2" aria-hidden>
      <div className="mb-2 flex items-center gap-3 px-1">
        <SkeletonLine className="w-24" />
        <SkeletonLine className="w-16" />
        <SkeletonLine className="w-16" />
      </div>
      <SkeletonBlock className="h-[320px] w-full sm:h-[380px]" />
    </div>
  )
}

/** Skeleton strip parameter (baris tabel padat). */
export function StripSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="divide-y divide-line" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 px-3 py-2">
          <SkeletonLine className="w-16" />
          <SkeletonLine className="w-8" />
          <SkeletonLine className="w-12" />
          <SkeletonLine className="w-12" />
          <SkeletonLine className="w-12" />
          <SkeletonLine className="w-12" />
        </div>
      ))}
    </div>
  )
}

/** Skeleton baris tabel riwayat. */
export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="divide-y divide-line" aria-hidden>
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-6 px-3 py-2">
          <SkeletonLine className="w-40 shrink-0" />
          <SkeletonLine className="w-16" />
          <SkeletonLine className="w-14" />
          <SkeletonLine className="w-20" />
          <SkeletonBlock className="h-4 w-16" />
        </div>
      ))}
    </div>
  )
}
