import { useSyncExternalStore } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

function subscribe(callback: () => void): () => void {
  const query = window.matchMedia(QUERY)
  query.addEventListener('change', callback)
  return () => query.removeEventListener('change', callback)
}

/**
 * Hormati `prefers-reduced-motion` untuk animasi grafik.
 *
 * Memakai `useSyncExternalStore` (bukan state + effect) supaya nilai awal
 * sudah benar pada render pertama dan tidak memicu render berantai.
 */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  )
}
