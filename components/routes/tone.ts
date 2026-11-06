import type { Reading } from '@/lib/fridge-types'

export type CellTone = 'alarm' | 'defrost' | 'muted' | 'done' | 'pending'

export function cellTone(reading?: Reading): CellTone {
  if (!reading) return 'pending'
  if (reading.status === 'alarm') return 'alarm'
  if (reading.status === 'defrost') return 'defrost'
  if (reading.status !== 'normal') return reading.value === null ? 'muted' : 'done'
  return reading.value !== null || reading.confirmed ? 'done' : 'pending'
}

export const TONE_CLASS: Record<CellTone, string> = {
  alarm: 'blink-alarm text-foreground',
  defrost: 'blink-defrost text-foreground',
  muted: 'border-muted-foreground/40 bg-muted text-muted-foreground',
  done: 'border-primary/50 bg-primary/10',
  pending: 'border-border bg-card',
}
