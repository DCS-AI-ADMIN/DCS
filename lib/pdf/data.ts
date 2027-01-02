import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { fmtDate, fmtTime, hkDateOf, slotKey } from '@/lib/dates'
import { overlayCustomerStatusReadings, type CustomerStatusCell } from '@/lib/customer-sheet-status'
import { overlayCustomerFreezeStopReadings, type FreezeStopSlotReading } from '@/lib/customer-sheet-stop'
import { applyCustomerSheetAsOf } from '@/lib/customer-sheet-asof'
import { entryTimeLabel, poFromFields, shownEntryDate, type ReadingStatus } from '@/lib/fridge-types'
import { yardContactEmail } from '@/lib/emails'
import { comparePdfEntry, fmtMonthDayZh, fmtPdfEntry, fmtTimeLoose } from '@/lib/pdf/legacy-format'

export type YardHeader = {
  code: string
  name: string
  address: string | null
  tel: string | null
  fax: string | null
  /** 內部寄件電郵，可多個。只用作雪櫃表同油表收件人。 */
  email: string | null
  /** 對外文件顯示嘅場地電郵（客戶雪櫃表、過貨表）。 */
  contactEmail: string | null
}

export type CustomerHeader = {
  id: string
  name: string
  short_code: string | null
  doc_title: string | null
  tel: string | null
  fax: string | null
  emails?: string[] | null
  print_customer_sheet: boolean
  po_required: boolean
}

export type CustomerReading = CustomerStatusCell

export type CustomerSheetRow = {
  container_no: string
  readings: Record<string, CustomerReading | string>
  custom_fields?: Record<string, unknown> | null
  po?: string | null
  set_point?: number | null
  entry_display?: string | null
  /** 入場欄：MM月DD日HH:MM，過貨則 MM月DD日過貨。 */
  entry_pdf?: string | null
  exit_display?: string | null
  entry_time_display?: string | null
  exit_time_display?: string | null
  entry_at?: string | null
  stopTime?: string | null
}

type InternalJoin = {
  custom_fields: Record<string, unknown> | null
  set_point: number | string | null
  entry_date: string | null
  declared_entry_date: string | null
  entry_at: string | null
  exit_date: string | null
  exit_at: string | null
  entry_label: string | null
  exit_label: string | null
  source: string | null
  freeze_start_label: string | null
  freeze_stop_at: string | null
}

export async function loadYardHeader(yard: string) {
  const supabase = createAdminClient()
  const { data } = await supabase
    .from('yards')
    .select('code, name, address, tel, fax, email, custom_fields')
    .eq('code', yard)
    .maybeSingle<Omit<YardHeader, 'contactEmail'> & { custom_fields: unknown }>()
  if (!data) return null
  const { custom_fields, ...header } = data
  return { ...header, contactEmail: yardContactEmail(custom_fields, header.email) || null }
}

export type CustomerSheetIndexRow = CustomerHeader & { count: number }

export async function loadCustomerSheetIndex(yard: string, date: string) {
  const byDate = await loadCustomerSheetIndexesForDates(yard, [date])
  return byDate.get(date) ?? []
}

/** Batch customer sheet indexes for many business dates (documents page). */
export async function loadCustomerSheetIndexesForDates(yard: string, dates: string[]) {
  const out = new Map<string, CustomerSheetIndexRow[]>()
  if (dates.length === 0) return out

  const supabase = createAdminClient()
  const { data, error } = await supabase
    .from('customer_fridge_logs')
    .select(
      'business_date, customer_id, customers!inner(id, name, short_code, doc_title, tel, fax, print_customer_sheet, po_required)',
    )
    .eq('yard_code', yard)
    .in('business_date', dates)
    .returns<{ business_date: string; customer_id: string; customers: CustomerHeader }[]>()

  if (error) {
    console.error('[pdf.data] customer index batch failed', yard, error.message)
    return out
  }

  const nested = new Map<string, Map<string, CustomerSheetIndexRow>>()
  for (const row of data ?? []) {
    const dayMap = nested.get(row.business_date) ?? new Map<string, CustomerSheetIndexRow>()
    const existing = dayMap.get(row.customer_id)
    if (existing) existing.count += 1
    else dayMap.set(row.customer_id, { ...row.customers, count: 1 })
    nested.set(row.business_date, dayMap)
  }

  for (const date of dates) {
    const dayMap = nested.get(date)
    out.set(
      date,
      dayMap ? [...dayMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-HK')) : [],
    )
  }
  return out
}

export async function loadCustomerSheet(
  yard: string,
  date: string,
  customerId: string,
  opts?: { asOf?: string | null },
) {
  const supabase = createAdminClient()
  const [{ data: customer }, { data: rows }, { data: slots }] = await Promise.all([
    supabase
      .from('customers')
      .select('id, name, short_code, doc_title, tel, fax, emails, print_customer_sheet, po_required')
      .eq('id', customerId)
      .maybeSingle<CustomerHeader>(),
    supabase
      .from('customer_fridge_logs')
      .select(
        'internal_log_id, container_no, readings, custom_fields, internal_fridge_logs(custom_fields, set_point, entry_date, declared_entry_date, entry_at, exit_date, exit_at, entry_label, exit_label, source, freeze_start_label, freeze_stop_at)',
      )
      .eq('yard_code', yard)
      .eq('business_date', date)
      .eq('customer_id', customerId)
      .order('container_no')
      .returns<(CustomerSheetRow & { internal_log_id: string; internal_fridge_logs: InternalJoin | null })[]>(),
    supabase
      .from('daily_sheet_slots')
      .select('slot_time, label')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .order('sort_order')
      .returns<{ slot_time: string; label: string }[]>(),
  ])

  const logIds = (rows ?? []).map((r) => r.internal_log_id)
  const [flaggedByLog, slotReadingsByLog] = await Promise.all([
    loadFlaggedReadings(date, logIds),
    loadSlotReadings(date, logIds),
  ])
  const slotKeys = (slots ?? []).map((s) => slotKey(s.slot_time))

  const rowList = (rows ?? [])
    .map(({ internal_fridge_logs, internal_log_id, ...r }) => {
      const setPoint =
        internal_fridge_logs?.set_point === null || internal_fridge_logs?.set_point === undefined
          ? null
          : Number(internal_fridge_logs.set_point)
      const entryAt = internal_fridge_logs?.entry_at ?? null
      const exitAt = internal_fridge_logs?.exit_at ?? null
      const freezeStopAt = internal_fridge_logs?.freeze_stop_at ?? null
      const stopOnDate = freezeStopAt && hkDateOf(freezeStopAt) === date
      const stopBefore = Boolean(freezeStopAt && hkDateOf(freezeStopAt) < date)
      const lastValidRaw = r.readings?._last
      const lastValid =
        typeof lastValidRaw === 'string' && lastValidRaw !== '' && Number.isFinite(Number(lastValidRaw))
          ? Number(lastValidRaw)
          : null
      const shownDate =
        internal_fridge_logs?.entry_date != null
          ? shownEntryDate({
              entry_date: internal_fridge_logs.entry_date,
              declared_entry_date: internal_fridge_logs.declared_entry_date,
            })
          : null
      const entryLabel = internal_fridge_logs
        ? entryTimeLabel({
            entry_label: internal_fridge_logs.entry_label,
            source: internal_fridge_logs.source,
            freeze_start_label: internal_fridge_logs.freeze_start_label,
          })
        : null
      return {
        ...r,
        po: poFromFields(internal_fridge_logs?.custom_fields ?? r.custom_fields),
        set_point: Number.isFinite(setPoint) ? setPoint : null,
        entry_display: shownDate ? fmtMonthDayZh(shownDate) : '',
        entry_pdf: fmtPdfEntry(shownDate, entryAt, entryLabel),
        exit_display: internal_fridge_logs?.exit_date ? fmtDate(internal_fridge_logs.exit_date) : '',
        entry_time_display: (() => {
          if (entryLabel) return entryLabel
          return entryAt ? fmtTimeLoose(fmtTime(entryAt)) : ''
        })(),
        exit_time_display: internal_fridge_logs?.exit_label
          ? internal_fridge_logs.exit_label
          : exitAt
            ? fmtTimeLoose(fmtTime(exitAt))
            : '',
        entry_at: entryAt,
        stopTime: stopOnDate && freezeStopAt ? fmtTime(freezeStopAt) : null,
        readings: fillPreEntryNil(
          overlayCustomerFreezeStopReadings(
            overlayCustomerStatusReadings(r.readings, flaggedByLog.get(internal_log_id) ?? {}),
            {
              slotKeys,
              stopTime: stopOnDate && freezeStopAt ? fmtTime(freezeStopAt) : null,
              stopBefore,
              entryTime:
                internal_fridge_logs?.entry_date === date && entryAt ? fmtTime(entryAt) : null,
              setPoint: Number.isFinite(setPoint) ? setPoint : null,
              lastValid,
              slotReadings: slotReadingsByLog.get(internal_log_id) ?? {},
            },
          ),
          date,
          internal_fridge_logs?.entry_date ?? null,
          entryAt,
        ),
      }
    })
    .sort((a, b) => comparePdfEntry(a.entry_at, b.entry_at, a.container_no, b.container_no))
  const slotList = (slots ?? []).map((s) => ({ key: slotKey(s.slot_time), label: s.label || slotKey(s.slot_time) }))
  const known = new Set(slotList.map((s) => s.key))
  const extra = new Set<string>()
  for (const r of rowList) {
    for (const k of Object.keys(r.readings ?? {})) if (k !== '_last' && !known.has(k)) extra.add(k)
  }
  const columns = [...slotList, ...[...extra].sort().map((k) => ({ key: k, label: k }))].sort((a, b) =>
    a.key.localeCompare(b.key),
  )

  const asOf = opts?.asOf ?? null
  if (!asOf) return { customer, rows: rowList, columns, asOf: null }

  const cut = applyCustomerSheetAsOf(columns, rowList, asOf)
  return { customer, rows: cut.rows, columns: cut.columns, asOf }
}

export function customerReadingText(value: CustomerReading | string | undefined) {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string') return value
  return value.display ?? ''
}

async function loadFlaggedReadings(date: string, logIds: string[]) {
  const out = new Map<string, Record<string, { status: ReadingStatus; value: number | null }>>()
  const ids = [...new Set(logIds.filter(Boolean))]
  if (ids.length === 0) return out

  const supabase = createAdminClient()
  for (let i = 0; i < ids.length; i += 80) {
    const { data, error } = await supabase
      .from('temperature_readings')
      .select('fridge_log_id, slot_time, value, status')
      .eq('business_date', date)
      .in('fridge_log_id', ids.slice(i, i + 80))
      .neq('status', 'normal')
      .returns<{ fridge_log_id: string; slot_time: string; value: number | string | null; status: ReadingStatus }[]>()
    if (error) {
      console.error('[pdf.data] flagged readings failed', date, error.message)
      continue
    }
    for (const row of data ?? []) {
      const slots = out.get(row.fridge_log_id) ?? {}
      slots[slotKey(row.slot_time)] = {
        status: row.status,
        value: row.value === null || row.value === undefined ? null : Number(row.value),
      }
      out.set(row.fridge_log_id, slots)
    }
  }
  return out
}

async function loadSlotReadings(date: string, logIds: string[]) {
  const out = new Map<string, Record<string, FreezeStopSlotReading>>()
  const ids = [...new Set(logIds.filter(Boolean))]
  if (ids.length === 0) return out

  const supabase = createAdminClient()
  for (let i = 0; i < ids.length; i += 80) {
    const { data, error } = await supabase
      .from('temperature_readings')
      .select('fridge_log_id, slot_time, value, status, confirmed_normal')
      .eq('business_date', date)
      .in('fridge_log_id', ids.slice(i, i + 80))
      .returns<
        {
          fridge_log_id: string
          slot_time: string
          value: number | string | null
          status: ReadingStatus
          confirmed_normal: boolean | null
        }[]
      >()
    if (error) {
      console.error('[pdf.data] slot readings failed', date, error.message)
      continue
    }
    for (const row of data ?? []) {
      const slots = out.get(row.fridge_log_id) ?? {}
      slots[slotKey(row.slot_time)] = {
        status: row.status,
        value: row.value === null || row.value === undefined ? null : Number(row.value),
        confirmed: Boolean(row.confirmed_normal),
      }
      out.set(row.fridge_log_id, slots)
    }
  }
  return out
}

/** 今日入場、未入場時段：客戶表顯示 NIL，即使舊資料仍係空白。 */
function fillPreEntryNil(
  readings: CustomerSheetRow['readings'] | undefined,
  date: string,
  entryDate: string | null,
  entryAt: string | null,
) {
  if (!readings || entryDate !== date || !entryAt) return readings ?? {}
  const entryTime = fmtTime(entryAt)
  const next = { ...readings }
  for (const [key, value] of Object.entries(next)) {
    if (key === '_last' || key >= entryTime) continue
    if (!customerReadingText(value)) next[key] = { display: 'NIL', source: 'label' }
  }
  return next
}
