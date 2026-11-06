import { EyeOff, RefreshCw, Siren, TriangleAlert, ZapOff, type LucideIcon } from 'lucide-react'
import { STATUS_LABELS, type ReadingStatus } from '@/lib/fridge-types'
import { cn } from '@/lib/utils'

export type FlagStatus = Exclude<ReadingStatus, 'normal'>

export const FLAG_STATUSES: FlagStatus[] = ['alarm', 'defrost', 'tripped', 'rotating_plug', 'not_visible']

const ICONS: Record<FlagStatus, LucideIcon> = {
  alarm: Siren,
  defrost: TriangleAlert,
  tripped: ZapOff,
  rotating_plug: RefreshCw,
  not_visible: EyeOff,
}

export const STATUS_TONE: Record<FlagStatus, string> = {
  alarm: 'text-destructive',
  defrost: 'text-warning',
  tripped: 'text-muted-foreground',
  rotating_plug: 'text-muted-foreground',
  not_visible: 'text-muted-foreground',
}

export function StatusIcon({
  status,
  className,
  decorative = false,
}: {
  status: ReadingStatus
  className?: string
  decorative?: boolean
}) {
  if (status === 'normal') return null
  const Icon = ICONS[status]
  return (
    <Icon
      className={cn('size-4 shrink-0', STATUS_TONE[status], className)}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : STATUS_LABELS[status]}
      role={decorative ? undefined : 'img'}
    />
  )
}
