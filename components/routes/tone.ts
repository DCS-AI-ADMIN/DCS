import type { Reading } from '@/lib/fridge-types'

export type CellTone = 'alarm' | 'defrost' | 'tripped' | 'rotating' | 'hidden' | 'longrun' | 'broken' | 'done' | 'pending'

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

const FLASHING: CellTone[] = ['alarm', 'defrost', 'tripped', 'rotating', 'hidden']

/**
 * Cell class for a container.
 * 長打 and 壞櫃 can stack on any of the 5 exclusive statuses.
 * When more than one flash colour applies, they take turns.
 */
export function cellToneClass(reading: Reading | undefined, longRun: boolean, broken = false): string {
  const tone = cellTone(reading)
  const flashing = FLASHING.includes(tone)
  if (broken && longRun && flashing) return `${TONE_CLASS[tone]} blink-cycle-status-longrun-broken`
  if (broken && longRun) return 'blink-cycle-longrun-broken text-foreground'
  if (broken && flashing) return `${TONE_CLASS[tone]} blink-cycle-broken`
  if (longRun && flashing) return `${TONE_CLASS[tone]} blink-cycle-longrun`
  if (broken) return TONE_CLASS.broken
  if (longRun) return TONE_CLASS.longrun
  return TONE_CLASS[tone]
}

export const TONE_CLASS: Record<CellTone, string> = {
  alarm: 'blink-alarm text-foreground',
  defrost: 'blink-defrost text-foreground',
  tripped: 'blink-tripped text-foreground',
  rotating: 'blink-rotating text-foreground',
  hidden: 'blink-hidden text-foreground',
  longrun: 'blink-longrun text-foreground',
  broken: 'blink-broken text-foreground',
  done: 'border-primary/50 bg-primary/10',
  pending: 'border-border bg-card',
}
