export type LedColor = 'ok' | 'warn' | 'danger' | 'info' | 'copper' | 'off'

const LED_CLASS: Record<LedColor, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  danger: 'bg-danger',
  info: 'bg-info',
  copper: 'bg-copper-bright',
  off: 'bg-line-strong',
}

interface LedProps {
  color: LedColor
  pulse?: boolean
  className?: string
}

/** LED mikro 6px persegi — indikator status presisi (bukan badge kapsul). */
export function Led({ color, pulse = false, className = '' }: LedProps) {
  return (
    <span
      aria-hidden
      className={`led ${LED_CLASS[color]} ${pulse ? 'animate-pulse-dot' : ''} ${className}`}
    />
  )
}
