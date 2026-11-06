import type { Reading } from '@/lib/fridge-types'

export type CellTone = 'alarm' | 'defrost' | 'tripped' | 'rotating' | 'hidden' | 'longrun' | 'done' | 'pending'

export function cellTone(reading?: Reading): CellTone {
  if (!reading) return 'pending'
  switch (reading.status) {
    case 'alarm':
      return 'alarm'
    case 'defrost':
      return 'defrost'
    case 'tripped':
      return 'tripped'
    case 'rotating_plug':
      return 'rotating'
    case 'not_visible':
      return 'hidden'
  }
  return reading.value !== null || reading.confirmed ? 'done' : 'pending'
}

export const TONE_CLASS: Record<CellTone, string> = {
  alarm: 'blink-alarm text-foreground',
  defrost: 'blink-defrost text-foreground',
  tripped: 'blink-tripped text-foreground',
  rotating: 'blink-rotating text-foreground',
  hidden: 'blink-hidden text-foreground',
  longrun: 'blink-longrun text-foreground',
  done: 'border-primary/50 bg-primary/10',
  pending: 'border-border bg-card',
}
