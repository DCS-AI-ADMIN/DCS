import 'server-only'
import { fmtDate, fmtTime, slotKey } from '@/lib/dates'
import { loadFridgeSheet, sortFridgeRowsByEntry } from '@/lib/fridge'
import { STATUS_LABELS, entryTimeLabel, type Reading } from '@/lib/fridge-types'
import { exportFileName } from '@/lib/export-file-name'
import { asOfFileExtra, asOfHint } from '@/lib/customer-sheet-asof'
import { customerReadingText, loadCustomerSheet } from '@/lib/pdf/data'
import { spreadsheetXml } from '@/lib/excel/response'

function readingCell(reading: Reading | undefined, forced: string | null) {
  if (forced) return forced
  if (!reading) return ''
  const value = reading.value === null ? '' : reading.value.toFixed(1)
  if (reading.status === 'normal') return `${value}${reading.isEstimated ? '*' : ''}`
  const label = STATUS_LABELS[reading.status] ?? reading.status
  return value ? `${value} ${label}` : label
}

/** Time column only: 11:50. Date stays in its own column, never prefixed here. */
function clock(at: string | null, label: string | null) {
  if (label) return label
  if (!at) return ''
  return fmtTime(at)
}

export async function buildInternalFridgeExcel(yard: string, date: string) {
  const data = await loadFridgeSheet(yard, date)
  if (!data.sheet) return null

  const headers = [
    'NO',
    '公司名稱',
    '柜號',
    '時間',
    '入櫃日期',
    'set temp',
    ...data.slots.map((slot) => slot.label || slotKey(slot.slot_time)),
    '走櫃時間',
    'PO.',
  ]

  const sorted = sortFridgeRowsByEntry(data.rows)
  const rows = sorted.map((row, i) => [
    i + 1,
    row.customer_name,
    row.container_no,
    entryTimeLabel(row) || clock(row.entry_at, null),
    fmtDate(row.declared_entry_date ?? row.entry_date),
    row.set_point === null ? '' : row.set_point,
    ...data.slots.map((slot) => readingCell(row.readings[slotKey(slot.slot_time)], slot.forced_label)),
    clock(row.exit_at, row.exit_label),
    row.po ?? '',
  ])

  const xml = spreadsheetXml('雪櫃表', headers, rows)
  const displayName = exportFileName({ type: '雪櫃表', yard, date }, 'xls')
  return { xml, displayName }
}

export async function buildCustomerFridgeExcel(
  yard: string,
  date: string,
  customerId: string,
  opts?: { asOf?: string | null },
) {
  const asOf = opts?.asOf ?? null
  const sheet = await loadCustomerSheet(yard, date, customerId, { asOf })
  if (!sheet.customer || sheet.rows.length === 0) return null

  const showPo = sheet.customer.po_required
  const headers = [
    'no',
    '存倉時間',
    '存倉日期',
    '貨櫃號碼',
    'set temp',
    ...sheet.columns.map((c) => c.label),
    '走櫃時間',
    ...(showPo ? ['PO.'] : []),
  ]

  const rows = sheet.rows.map((row, i) => [
    i + 1,
    row.entry_time_display ?? '',
    row.entry_display ?? '',
    row.container_no,
    row.set_point ?? '',
    ...sheet.columns.map((c) => customerReadingText(row.readings?.[c.key])),
    row.exit_time_display ?? '',
    ...(showPo ? [row.po ?? ''] : []),
  ])

  const xml = spreadsheetXml(asOf ? `客戶雪櫃表 ${asOfHint(asOf)}` : '客戶雪櫃表', headers, rows, asOf ? asOfHint(asOf) : null)
  const displayName = exportFileName(
    { customer: sheet.customer.name, type: '雪櫃表', yard, date, extra: asOf ? asOfFileExtra(asOf) : null },
    'xls',
  )
  return { xml, displayName }
}
