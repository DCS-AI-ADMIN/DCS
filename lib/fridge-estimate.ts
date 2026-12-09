import { isSlotMissing } from '@/lib/fridge-eligibility'
import type { FridgeRow, SheetSlot } from '@/lib/fridge-types'

/** Same spread as「自動數據」: Set Point ±0.5, in 0.1 steps. */
const OFFSETS = [-0.5, -0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4, 0.5]

export function estimateFromSetPoint(setPoint: number, random: () => number = Math.random) {
  const offset = OFFSETS[Math.floor(random() * OFFSETS.length)]!
  return Math.round((setPoint + offset) * 10) / 10
}

/** Unread editable cells in one slot. NIL, OUT, forced, and already recorded cells are left alone. */
export function estimatesForMissingSlot(
  rows: FridgeRow[],
  slot: SheetSlot,
  date: string,
  random: () => number = Math.random,
) {
  const items: { logId: string; slot: string; value: number }[] = []
  let skippedNoSetPoint = 0
  let skippedBroken = 0
  for (const row of rows) {
    if (!isSlotMissing(row, slot, date)) continue
    if (row.broken) {
      skippedBroken += 1
      continue
    }
    if (row.set_point === null || row.set_point === undefined) {
      skippedNoSetPoint += 1
      continue
    }
    items.push({
      logId: row.id,
      slot: slot.slot_time,
      value: estimateFromSetPoint(row.set_point, random),
    })
  }
  return { items, skippedNoSetPoint, skippedBroken }
}
