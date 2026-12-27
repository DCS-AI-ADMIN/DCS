import type { ReadingStatus } from './fridge-types'

/** Keep in sync with STATUS_LABELS; this file is also loaded by node tests. */
const STATUS_LABELS: Record<ReadingStatus, string> = {
  normal: '正常',
  alarm: '警報',
  defrost: '溶雪',
  not_visible: '睇唔到',
  tripped: '跳掣',
  rotating_plug: '輪插',
}

export type CustomerStatusCell = {
  display?: string
  source?: string
  is_fallback?: boolean
  status?: ReadingStatus
}

/** Same text as the internal fridge sheet PDF: temperature plus status name, or the status name alone. */
export function customerStatusDisplay(status: ReadingStatus, value: number | null) {
  const label = STATUS_LABELS[status] ?? status
  if (value == null || !Number.isFinite(value)) return label
  return `${value.toFixed(1)} ${label}`
}

export function isCustomerStatusAlert(cell: CustomerStatusCell | string | undefined) {
  if (!cell) return false
  if (typeof cell === 'string') return cell.includes('警報') || cell.includes('跳掣')
  if (cell.status === 'alarm' || cell.status === 'tripped') return true
  const text = cell.display ?? ''
  return text.includes('警報') || text.includes('跳掣')
}

/** Keep NIL / OUT / forced labels; otherwise show the recorded status instead of auto-filled Set Point. */
export function overlayCustomerStatusCell(
  cell: CustomerStatusCell | string | undefined,
  reading: { status: ReadingStatus; value: number | null } | undefined,
): CustomerStatusCell | string | undefined {
  if (!reading || reading.status === 'normal') return cell
  if (cell && typeof cell === 'object' && cell.source === 'label') return cell
  return {
    display: customerStatusDisplay(reading.status, reading.value),
    source: 'status',
    is_fallback: false,
    status: reading.status,
  }
}

export function overlayCustomerStatusReadings(
  readings: Record<string, CustomerStatusCell | string> | undefined,
  flagged: Record<string, { status: ReadingStatus; value: number | null }>,
) {
  const next = { ...(readings ?? {}) }
  for (const [slot, reading] of Object.entries(flagged)) {
    next[slot] = overlayCustomerStatusCell(next[slot], reading) as CustomerStatusCell | string
  }
  return next
}
