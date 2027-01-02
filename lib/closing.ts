import 'server-only'
import { overlayCustomerStatusReadings } from '@/lib/customer-sheet-status'
import { overlayCustomerFreezeStopReadings, type FreezeStopSlotReading } from '@/lib/customer-sheet-stop'
import { fmtTime, hkDateOf, slotKey } from '@/lib/dates'
import type { ReadingStatus } from '@/lib/fridge-types'
import { createClient } from '@/lib/supabase/server'

export type CellSource =
  | 'actual'
  | 'confirmed'
  | 'estimated'
  | 'set_point'
  | 'previous'
  | 'no_source'
  | 'label'
  | 'blank'
  | 'status'
export type CustomerCell = { display: string; source: CellSource }

export type ClosingCheck = {
  blockers: string[]
  missing_readings: { container_no: string; customer: string; slot: string }[]
  missing_set_point: { container_no: string; customer: string }[]
  no_source: { container_no: string; customer: string; slot: string }[]
}

export type CustomerSheet = {
  id: string
  name: string
  shortCode: string | null
  printSheet: boolean
  rows: {
    id: string
    containerNo: string
    cells: Record<string, CustomerCell>
    stopTime: string | null
  }[]
}

export type ClosingData = {
  sheet: {
    status: 'open' | 'closed'
    closed_at: string | null
    operator_id: string | null
    operator_name: string | null
  } | null
  slots: { key: string; label: string | null }[]
  check: ClosingCheck | null
  checkError: string | null
  customers: CustomerSheet[]
}

type CustomerRow = {
  id: string
  name: string
  short_code: string | null
  is_vip: boolean
  vip_order: number | null
  print_customer_sheet: boolean
}

export async function earlierOpenSheetDate(yard: string, date: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('daily_sheets')
    .select('business_date')
    .eq('yard_code', yard)
    .eq('status', 'open')
    .lt('business_date', date)
    .order('business_date')
    .limit(1)
    .maybeSingle<{ business_date: string }>()
  return data?.business_date ?? null
}

export async function loadClosing(yard: string, date: string, runCheck: boolean): Promise<ClosingData> {
  const supabase = await createClient()

  const [{ data: sheet }, { data: slotRows }] = await Promise.all([
    supabase
      .from('daily_sheets')
      .select('status, closed_at, operator_id, operator_name')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .maybeSingle(),
    supabase
      .from('daily_sheet_slots')
      .select('slot_time, label, sort_order')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .order('sort_order'),
  ])

  const slots = (slotRows ?? []).map((s) => ({ key: String(s.slot_time).slice(0, 5), label: s.label as string | null }))

  if (!sheet) return { sheet: null, slots, check: null, checkError: null, customers: [] }

  let check: ClosingCheck | null = null
  let checkError: string | null = null
  if (runCheck && sheet.status === 'open') {
    const { data, error } = await supabase.rpc('prepare_closing', { p_yard: yard, p_date: date })
    if (error) {
      console.error('[closing] prepare failed', error.code, error.message)
      checkError = error.code === 'P0001' || error.code === '42501' ? error.message : '檢查失敗，請再試。'
    } else {
      check = data as ClosingCheck
    }
  }

  const { data: logs } = await supabase
    .from('customer_fridge_logs')
    .select(
      'id, internal_log_id, container_no, readings, customer:customers(id, name, short_code, is_vip, vip_order, print_customer_sheet), internal_fridge_logs(set_point, entry_date, entry_at, freeze_stop_at)',
    )
    .eq('yard_code', yard)
    .eq('business_date', date)
    .order('container_no')

  const [flaggedByLog, slotReadingsByLog] = await Promise.all([
    loadFlaggedReadings(yard, date),
    loadSlotReadings(yard, date),
  ])
  const slotKeys = slots.map((s) => s.key)

  const byCustomer = new Map<string, CustomerSheet & { order: [number, number] }>()
  for (const log of logs ?? []) {
    const c = (Array.isArray(log.customer) ? log.customer[0] : log.customer) as CustomerRow | null
    if (!c) continue
    let group = byCustomer.get(c.id)
    if (!group) {
      group = {
        id: c.id,
        name: c.name,
        shortCode: c.short_code,
        printSheet: c.print_customer_sheet,
        rows: [],
        order: [c.is_vip ? 0 : 1, c.vip_order ?? 9999],
      }
      byCustomer.set(c.id, group)
    }
    const internal = (
      Array.isArray(log.internal_fridge_logs) ? log.internal_fridge_logs[0] : log.internal_fridge_logs
    ) as {
      set_point: number | string | null
      entry_date: string | null
      entry_at: string | null
      freeze_stop_at: string | null
    } | null
    const freezeStopAt = internal?.freeze_stop_at ?? null
    const setPoint =
      internal?.set_point === null || internal?.set_point === undefined ? null : Number(internal.set_point)
    const lastValidRaw = (log.readings as { _last?: string } | null)?._last
    const lastValid =
      typeof lastValidRaw === 'string' && lastValidRaw !== '' && Number.isFinite(Number(lastValidRaw))
        ? Number(lastValidRaw)
        : null
    const readings = overlayCustomerFreezeStopReadings(
      overlayCustomerStatusReadings(
        (log.readings ?? {}) as Record<string, CustomerCell | string>,
        flaggedByLog.get(log.internal_log_id) ?? {},
      ),
      {
        slotKeys,
        stopTime: freezeStopAt && hkDateOf(freezeStopAt) === date ? fmtTime(freezeStopAt) : null,
        stopBefore: Boolean(freezeStopAt && hkDateOf(freezeStopAt) < date),
        entryTime: internal?.entry_date === date && internal.entry_at ? fmtTime(internal.entry_at) : null,
        setPoint: Number.isFinite(setPoint) ? setPoint : null,
        lastValid,
        slotReadings: slotReadingsByLog.get(log.internal_log_id) ?? {},
      },
    )
    const cells: Record<string, CustomerCell> = {}
    for (const [k, v] of Object.entries(readings)) {
      if (!k.startsWith('_') && typeof v === 'object') {
        cells[k] = { display: v.display ?? '', source: (v.source as CellSource) ?? 'blank' }
      }
    }
    group.rows.push({
      id: log.id,
      containerNo: log.container_no,
      cells,
      stopTime: freezeStopAt && hkDateOf(freezeStopAt) === date ? fmtTime(freezeStopAt) : null,
    })
  }

  const customers = [...byCustomer.values()]
    .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.name.localeCompare(b.name, 'zh-HK'))
    .map(({ order: _order, ...rest }) => rest)

  return { sheet: sheet as ClosingData['sheet'], slots, check, checkError, customers }
}

async function loadFlaggedReadings(yard: string, date: string) {
  const supabase = await createClient()
  const out = new Map<string, Record<string, { status: ReadingStatus; value: number | null }>>()
  const { data, error } = await supabase
    .from('temperature_readings')
    .select('fridge_log_id, slot_time, value, status')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .neq('status', 'normal')
    .returns<{ fridge_log_id: string; slot_time: string; value: number | string | null; status: ReadingStatus }[]>()
  if (error) {
    console.error('[closing] flagged readings failed', yard, date, error.message)
    return out
  }
  for (const row of data ?? []) {
    const slots = out.get(row.fridge_log_id) ?? {}
    slots[slotKey(row.slot_time)] = {
      status: row.status,
      value: row.value === null || row.value === undefined ? null : Number(row.value),
    }
    out.set(row.fridge_log_id, slots)
  }
  return out
}

async function loadSlotReadings(yard: string, date: string) {
  const supabase = await createClient()
  const out = new Map<string, Record<string, FreezeStopSlotReading>>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from('temperature_readings')
      .select('fridge_log_id, slot_time, value, status, confirmed_normal')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .range(from, from + 999)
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
      console.error('[closing] slot readings failed', yard, date, error.message)
      return out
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
    if (!data || data.length < 1000) break
  }
  return out
}
