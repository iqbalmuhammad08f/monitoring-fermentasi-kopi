import type { LucideIcon, LucideProps } from 'lucide-react'

interface IconProps extends Omit<LucideProps, 'ref'> {
  icon: LucideIcon
}

/**
 * Wrapper ikon — strokeWidth 1.75 seragam di seluruh sistem
 * (garis tipis presisi, bukan outline tebal template).
 */
export function Icon({ icon: IconComponent, size = 16, strokeWidth = 1.75, ...rest }: IconProps) {
  return <IconComponent size={size} strokeWidth={strokeWidth} aria-hidden {...rest} />
}
