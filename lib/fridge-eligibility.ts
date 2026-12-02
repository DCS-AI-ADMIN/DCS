import { fmtTime, slotKey } from '@/lib/dates'
import type { FridgeRow, Reading, SheetSlot } from '@/lib/fridge-types'

/** True when the cell has a real reading, abnormal status, or「全部正常」confirmed. */
export function isReadingRecorded(reading: Reading | undefined | null) {
  if (!reading) return false
  if (reading.confirmed) return true
  if (reading.value !== null) return true
  if (reading.status !== 'normal') return true
  return false
}

export function inFreezeWindow(key: string, start: string | null, end: string | null) {
  if (!start || !end) return true
  return start < end ? key >= start && key <= end : key >= start || key <= end
}

export type SlotCellKind = 'editable' | 'out' | 'nil' | 'forced'

function isTransferFreezeEntry(row: FridgeRow, date: string) {
  if (row.entry_date !== date) return false
  return (
    row.source === 'transfer_freeze' ||
    row.freeze_start_label === '過貨' ||
    row.entry_label === '過貨'
  )
}

/** Mirror sheet-row display rules: OUT / NIL / forced slots are not「未抄」. */
export function slotCellKind(row: FridgeRow, slot: SheetSlot, date: string): SlotCellKind {
  if (slot.forced_label) return 'forced'

  const key = slotKey(slot.slot_time)
  const hasReading = row.readings[key] != null
  const exitTime = row.exit_date === date && row.exit_at ? fmtTime(row.exit_at) : null
  const freezeStopTime = row.freeze_stop_at && row.freeze_stop_at.slice(0, 10) === date ? fmtTime(row.freeze_stop_at) : null
  const entryTime = row.entry_date === date ? fmtTime(row.entry_at) : null

  const isOut =
    (exitTime != null && key > exitTime) || (freezeStopTime != null && key > freezeStopTime && !hasReading)
  if (isOut) return 'out'

  // 過貨打凍：07:30／10:30（nil_on_transfer）一律 <NIL>，即使入場係 08:00
  const transferNil = isTransferFreezeEntry(row, date) && Boolean(slot.nil_on_transfer)
  const isNil =
    !hasReading &&
    (transferNil ||
      (entryTime != null && key < entryTime) ||
      !inFreezeWindow(key, row.freeze_window_start, row.freeze_window_end))
  if (isNil) return 'nil'

  return 'editable'
}

export function isSlotMissing(row: FridgeRow, slot: SheetSlot, date: string) {
  if (slotCellKind(row, slot, date) !== 'editable') return false
  return !isReadingRecorded(row.readings[slotKey(slot.slot_time)])
}

export function rowHasMissing(row: FridgeRow, slots: SheetSlot[], date: string) {
  return slots.some((slot) => isSlotMissing(row, slot, date))
}

export function missingContainersBySlot(rows: FridgeRow[], slots: SheetSlot[], date: string) {
  const out: Record<string, string[]> = {}
  for (const slot of slots) {
    if (slot.forced_label) continue
    const key = slotKey(slot.slot_time)
    out[key] = rows.filter((row) => isSlotMissing(row, slot, date)).map((row) => row.container_no)
  }
  return out
}
