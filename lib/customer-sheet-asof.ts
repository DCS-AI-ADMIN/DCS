const ASOF_RE = /^\d{2}:\d{2}$/
const TZ = 'Asia/Hong_Kong'

function slotKey(slotTime: string) {
  return slotTime.slice(0, 5)
}

export type AsOfColumn = { key: string; label: string }

export type AsOfCell = {
  display?: string
  source?: string
  is_fallback?: boolean
  status?: string
}

export function parseAsOfTime(raw: string | null | undefined) {
  if (!raw) return null
  const value = raw.trim().slice(0, 5)
  if (!ASOF_RE.test(value)) return null
  const [hour, minute] = value.split(':').map(Number)
  if (hour > 23 || minute > 59) return null
  return value
}

export function hkNowAsOf(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now)
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00'
  const hour = pick('hour') === '24' ? '00' : pick('hour')
  return `${hour}:${pick('minute')}`
}

export function asOfHint(asOf: string) {
  return `截至 ${asOf}`
}

export function asOfFileExtra(asOf: string) {
  return `截至${asOf.replace(':', '')}`
}

export function slotsUpToAsOf<T extends { key: string }>(slots: T[], asOf: string) {
  return slots.filter((slot) => slotKey(slot.key) <= asOf)
}

function freezeStopLabelSlot(slotKeys: string[], stopTime: string) {
  return [...slotKeys].sort().find((key) => key > stopTime) ?? null
}

function freezeStopLabel(stopTime: string) {
  const [hour, minute] = stopTime.split(':')
  return `${Number(hour)}:${minute}停`
}

/** If the stop label slot was cut off, put「HH:MM停」on the last kept column. */
export function preserveCutoffFreezeStopLabel<T extends AsOfCell | string>(
  readings: Record<string, T> | undefined,
  opts: {
    allSlotKeys: string[]
    keptSlotKeys: string[]
    stopTime: string | null
    asOf: string
  },
) {
  const next = { ...(readings ?? {}) }
  const stopTime = opts.stopTime
  if (!stopTime || stopTime > opts.asOf) return next

  const labelSlot = freezeStopLabelSlot(opts.allSlotKeys, stopTime)
  if (!labelSlot || opts.keptSlotKeys.includes(labelSlot)) return next

  const lastKept = opts.keptSlotKeys[opts.keptSlotKeys.length - 1]
  if (!lastKept) return next

  next[lastKept] = { display: freezeStopLabel(stopTime), source: 'label' } as T
  return next
}

const INTERIM_KEEP_SOURCES = new Set(['actual', 'status', 'label', 'estimated'])

/** Interim sheets leave uncopied fallback cells blank instead of Set Point stars. */
export function blankInterimUncopiedCells<T extends AsOfCell | string>(
  readings: Record<string, T> | undefined,
  keptSlotKeys: string[],
) {
  const next = { ...(readings ?? {}) }
  for (const key of keptSlotKeys) {
    const cell = next[key]
    if (cell == null || typeof cell === 'string') continue
    if (cell.source && INTERIM_KEEP_SOURCES.has(cell.source)) continue
    next[key] = { display: '', source: 'blank' } as T
  }
  return next
}

export function lastSlotUpToAsOf(slots: { key: string }[], asOf: string) {
  const kept = slotsUpToAsOf(slots, asOf)
  return kept[kept.length - 1]?.key ?? null
}

export function applyCustomerSheetAsOf<
  TRow extends { readings: Record<string, AsOfCell | string>; stopTime?: string | null },
>(
  columns: AsOfColumn[],
  rows: TRow[],
  asOf: string,
) {
  const kept = slotsUpToAsOf(columns, asOf)
  const allSlotKeys = columns.map((column) => column.key)
  const keptSlotKeys = kept.map((column) => column.key)
  return {
    columns: kept,
    rows: rows.map((row) => ({
      ...row,
      readings: blankInterimUncopiedCells(
        preserveCutoffFreezeStopLabel(row.readings, {
          allSlotKeys,
          keptSlotKeys,
          stopTime: row.stopTime ?? null,
          asOf,
        }),
        keptSlotKeys,
      ),
    })),
  }
}

export function missingReadingsUpToAsOf<T extends { slot: string }>(missing: T[], asOf: string) {
  return missing.filter((item) => slotKey(item.slot) <= asOf)
}
