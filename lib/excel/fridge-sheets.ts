import 'server-only'
import { fmtDate, fmtTime, hkDateOf, slotKey } from '@/lib/dates'
import { loadFridgeSheet, sortFridgeRowsByEntry } from '@/lib/fridge'
import { STATUS_LABELS, type Reading } from '@/lib/fridge-types'
import { customerReadingText, loadCustomerSheet, pdfFileName } from '@/lib/pdf/data'
import { spreadsheetXml } from '@/lib/excel/response'

function readingCell(reading: Reading | undefined, forced: string | null) {
  if (forced) return forced
  if (!reading) return ''
  const value = reading.value === null ? '' : reading.value.toFixed(1)
  if (reading.status === 'normal') return `${value}${reading.isEstimated ? '*' : ''}`
  const label = STATUS_LABELS[reading.status] ?? reading.status
  return value ? `${value} ${label}` : label
}

function moment(date: string, at: string | null, label: string | null, sheetDate: string) {
  if (label) return label
  if (!at) return ''
  const day = hkDateOf(at)
  return day === sheetDate ? fmtTime(at) : `${fmtDate(day).slice(0, 5)} ${fmtTime(at)}`
}

export async function buildInternalFridgeExcel(yard: string, date: string) {
  const data = await loadFridgeSheet(yard, date)
  if (!data.sheet) return null

  const headers = [
    '#',
    '櫃號',
    '客戶',
    '入場',
    'SET POINT',
    ...data.slots.map((slot) => slot.label || slotKey(slot.slot_time)),
    '離場',
    '備註',
  ]

  const sorted = sortFridgeRowsByEntry(data.rows)
  const rows = sorted.map((row, i) => [
    i + 1,
    row.container_no,
    row.customer_name,
    moment(row.entry_date, row.entry_at, row.entry_label, date),
    row.set_point === null ? '' : row.set_point,
    ...data.slots.map((slot) => readingCell(row.readings[slotKey(slot.slot_time)], slot.forced_label)),
    moment(row.exit_date ?? date, row.exit_at, row.exit_label, date),
    [row.long_run ? '長打' : '', row.remark].filter(Boolean).join(' '),
  ])

  const xml = spreadsheetXml('雪櫃表', headers, rows)
  const displayName = `${pdfFileName([yard, date, '雪櫃表'])}.xls`
  return { xml, displayName }
}

export async function buildCustomerFridgeExcel(yard: string, date: string, customerId: string) {
  const sheet = await loadCustomerSheet(yard, date, customerId)
  if (!sheet.customer || sheet.rows.length === 0) return null

  const showPo = sheet.customer.po_required
  const headers = [
    '#',
    '櫃號',
    ...(showPo ? ['P.O'] : []),
    '入場日期',
    'SET POINT',
    '離場日期',
    ...sheet.columns.map((c) => c.label),
  ]

  const rows = sheet.rows.map((row, i) => [
    i + 1,
    row.container_no,
    ...(showPo ? [row.po ?? ''] : []),
    row.entry_display ?? '',
    row.set_point ?? '',
    row.exit_display ?? '',
    ...sheet.columns.map((c) => customerReadingText(row.readings?.[c.key])),
  ])

  const xml = spreadsheetXml('客戶雪櫃表', headers, rows)
  const displayName = `${pdfFileName([sheet.customer.short_code || sheet.customer.name, yard, date])}.xls`
  return { xml, displayName }
}
