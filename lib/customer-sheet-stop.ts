import type { CustomerStatusCell } from './customer-sheet-status'
import type { ReadingStatus } from './fridge-types'

function freezeStopLabelSlot(slotKeys: string[], stopTime: string) {
  return [...slotKeys].sort().find((key) => key > stopTime) ?? null
}

function freezeStopLabel(stopTime: string) {
  const [hour, minute] = stopTime.split(':')
  return `${Number(hour)}:${minute}停`
}

function isFreezeStopLabel(display: string | undefined) {
  return Boolean(display && /^\d{1,2}:\d{2}停$/.test(display))
}

/** Keep in sync with STATUS_LABELS; this file is also loaded by node tests. */
const STATUS_LABELS: Record<ReadingStatus, string> = {
  normal: '正常',
  alarm: '警報',
  defrost: '溶雪',
  not_visible: '睇唔到',
  tripped: '跳掣',
  rotating_plug: '輪插',
}

function customerStatusDisplay(status: ReadingStatus, value: number | null) {
  const label = STATUS_LABELS[status] ?? status
  if (value == null || !Number.isFinite(value)) return label
  return `${value.toFixed(1)} ${label}`
}

export type FreezeStopSlotReading = {
  status: ReadingStatus
  value: number | null
  confirmed?: boolean
}

function cellDisplay(cell: CustomerStatusCell | string | undefined) {
  if (cell == null) return ''
  if (typeof cell === 'string') return cell
  return cell.display ?? ''
}

function cellSource(cell: CustomerStatusCell | string | undefined) {
  if (!cell || typeof cell === 'string') return ''
  return cell.source ?? ''
}

/** Typhoon / rest / forced labels stay; NIL / OUT / 停 / 打 can be rewritten. */
function keepForcedLabel(cell: CustomerStatusCell | string | undefined) {
  const display = cellDisplay(cell)
  if (cellSource(cell) !== 'label' || !display) return false
  if (display === 'OUT' || display === 'NIL') return false
  if (isFreezeStopLabel(display) || display.endsWith('打')) return false
  return true
}

function restoredCell(
  slot: string,
  entryTime: string | null,
  reading: FreezeStopSlotReading | undefined,
  setPoint: number | null,
  lastValid: number | null,
): CustomerStatusCell {
  if (entryTime && slot < entryTime) return { display: 'NIL', source: 'label' }
  if (reading && reading.status !== 'normal') {
    return {
      display: customerStatusDisplay(reading.status, reading.value),
      source: 'status',
      is_fallback: false,
      status: reading.status,
    }
  }
  if (reading?.value != null && Number.isFinite(reading.value)) {
    return { display: reading.value.toFixed(1), source: 'actual', is_fallback: false }
  }
  if (reading?.confirmed && (setPoint ?? lastValid) != null) {
    return { display: (setPoint ?? lastValid)!.toFixed(1), source: 'confirmed', is_fallback: true }
  }
  if (setPoint != null) return { display: setPoint.toFixed(1), source: 'set_point', is_fallback: true }
  if (lastValid != null) return { display: lastValid.toFixed(1), source: 'previous', is_fallback: true }
  return { display: '', source: 'no_source', is_fallback: true }
}

/**
 * Put「HH:MM停」in the first slot after freeze-stop.
 * Slots at or before the stop keep their temperature. After the last slot, hide the stop label.
 */
export function overlayCustomerFreezeStopReadings(
  readings: Record<string, CustomerStatusCell | string> | undefined,
  opts: {
    slotKeys: string[]
    stopTime: string | null
    stopBefore?: boolean
    entryTime?: string | null
    setPoint?: number | null
    lastValid?: number | null
    slotReadings?: Record<string, FreezeStopSlotReading>
  },
) {
  const next = { ...(readings ?? {}) }
  const stopTime = opts.stopTime
  const stopBefore = Boolean(opts.stopBefore)
  if (!stopBefore && !stopTime) return next

  const labelSlot = stopTime ? freezeStopLabelSlot(opts.slotKeys, stopTime) : null
  const entryTime = opts.entryTime ?? null
  const setPoint = opts.setPoint ?? null
  const lastValid = opts.lastValid ?? null
  const slotReadings = opts.slotReadings ?? {}

  for (const slot of opts.slotKeys) {
    const cell = next[slot]
    if (keepForcedLabel(cell)) continue
    if (stopBefore) {
      next[slot] = { display: 'OUT', source: 'label' }
      continue
    }
    if (!stopTime) continue
    if (labelSlot && slot === labelSlot) {
      next[slot] = { display: freezeStopLabel(stopTime), source: 'label' }
      continue
    }
    if (slot > stopTime) {
      next[slot] = { display: 'OUT', source: 'label' }
      continue
    }
    const display = cellDisplay(cell)
    if (isFreezeStopLabel(display) || display === 'OUT') {
      next[slot] = restoredCell(slot, entryTime, slotReadings[slot], setPoint, lastValid)
    }
  }
  return next
}
