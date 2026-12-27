import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { addDays, hkNowRounded, hkToday, slotKey } from '@/lib/dates'
import { paramToSlot, slotToParam } from '@/lib/fridge-params'
import { loadLatestRemarks, remarkAsOf } from '@/lib/fridge-remarks'
import {
  compareCheckInCustomers,
  isBroken,
  isLongRun,
  poFromFields,
  type CustomerOption,
  type FridgeRow,
  type Reading,
  type SheetInfo,
  type SheetSlot,
} from '@/lib/fridge-types'

export { paramToSlot, slotToParam }

/** PDF / Excel：以入場日期時間排序。 */
export function sortFridgeRowsByEntry(rows: FridgeRow[]) {
  return [...rows].sort((a, b) => {
    const byEntry = a.entry_at.localeCompare(b.entry_at)
    if (byEntry) return byEntry
    return a.container_no.localeCompare(b.container_no)
  })
}

export async function getSheetDates(yard: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('daily_sheets')
    .select('business_date, status')
    .eq('yard_code', yard)
    .order('business_date', { ascending: false })
    .limit(1)
    .maybeSingle<{ business_date: string; status: 'open' | 'closed' }>()
  return data
}

export async function getYardOverviewStats(yard: string) {
  const supabase = await createClient()
  const [{ count }, sheet] = await Promise.all([
    supabase
      .from('internal_fridge_logs')
      .select('id', { count: 'exact', head: true })
      .eq('yard_code', yard)
      .is('exit_at', null),
    getSheetDates(yard),
  ])
  return {
    onSiteCount: count ?? 0,
    sheet,
  }
}

export async function resolveDefaultDate(yard: string) {
  const last = await getSheetDates(yard)
  if (!last) return hkToday()
  if (last.status === 'open') return last.business_date
  const next = addDays(last.business_date, 1)
  return next <= addDays(hkToday(), 1) ? next : last.business_date
}

export async function currentSlotParam(yard: string, date: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('daily_sheet_slots')
    .select('slot_time')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .order('sort_order')
    .returns<{ slot_time: string }[]>()
  if (!data?.length) return null
  const now = hkNowRounded()
  const isToday = date === hkToday()
  const passed = isToday ? data.filter((s) => slotKey(s.slot_time) <= now) : []
  const pick = passed.at(-1) ?? data[0]
  return slotToParam(pick.slot_time)
}

export async function loadFridgeSheet(yard: string, date: string) {
  const supabase = await createClient()

  const [{ data: sheet }, last, { data: customers }] = await Promise.all([
    supabase
      .from('daily_sheets')
      .select('status, needs_pdf_regen, opening_fridge_count, is_holiday, business_status, business_start, business_end, is_custom_schedule, early_close_at, early_close_reason, operator_id, operator_name')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .maybeSingle<SheetInfo>(),
    getSheetDates(yard),
    supabase
      .from('customers')
      .select(
        'id, name, is_active, is_vip, vip_order, freeze_window_start, freeze_window_end, instant_freeze_stop, po_required, po_requirement',
      )
      .returns<
        (CustomerOption & {
          is_active: boolean
          is_vip: boolean
          vip_order: number | null
          freeze_window_start: string | null
          freeze_window_end: string | null
          instant_freeze_stop: boolean
          po_required: boolean
          po_requirement: string | null
        })[]
      >(),
  ])

  const customerList = [...(customers ?? [])].sort(compareCheckInCustomers)
  const lastDate = last?.business_date ?? null
  const lastStatus = last?.status ?? null
  const canOpen =
    !sheet &&
    (lastDate === null
      ? date <= addDays(hkToday(), 1)
      : lastStatus === 'closed' && date === addDays(lastDate, 1))

  if (!sheet) {
    return {
      sheet: null,
      lastDate,
      lastStatus,
      canOpen,
      slots: [] as SheetSlot[],
      rows: [] as FridgeRow[],
      customers: customerList.filter((c) => c.is_active),
    }
  }

  const [{ data: slots }, { data: logs }] = await Promise.all([
    supabase
      .from('daily_sheet_slots')
      .select('slot_time, label, forced_label, nil_on_transfer')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .order('sort_order')
      .returns<SheetSlot[]>(),
    supabase
      .from('internal_fridge_logs')
      .select(
        'id, container_no, customer_id, set_point, entry_date, declared_entry_date, entry_at, entry_label, exit_date, exit_at, exit_label, freeze_start_label, freeze_stop_at, source, custom_fields, bk_at, bk_remind_at, bk_transfer',
      )
      .eq('yard_code', yard)
      .lte('entry_date', date)
      .or(`exit_date.is.null,exit_date.gte.${date}`)
      .returns<
        (Omit<
          FridgeRow,
          | 'customer_name'
          | 'isNewToday'
          | 'readings'
          | 'remark'
          | 'long_run'
          | 'broken'
          | 'po'
          | 'po_required'
          | 'freeze_window_start'
          | 'freeze_window_end'
          | 'instant_freeze_stop'
        > & { custom_fields: unknown })[]
      >(),
  ])

  const logList = logs ?? []
  const ids = logList.map((l) => l.id)

  const readingsRes = ids.length
    ? await supabase
        .from('temperature_readings')
        .select('fridge_log_id, slot_time, value, status, confirmed_normal, is_estimated, recorded_at')
        .eq('business_date', date)
        .in('fridge_log_id', ids)
    : { data: [] as never[], error: null }

  if (readingsRes.error) {
    console.error('[fridge] readings load failed', readingsRes.error.message)
  }

  let notes: { fridge_log_id: string; business_date: string; remark: string | null }[] = []
  if (ids.length) {
    try {
      notes = await loadLatestRemarks(ids, (logId) =>
        supabase
          .from('fridge_daily_notes')
          .select('fridge_log_id, business_date, remark')
          .eq('fridge_log_id', logId)
          .lte('business_date', date)
          .order('business_date', { ascending: false })
          .limit(1),
      )
    } catch (error) {
      console.error('[fridge] remarks load failed', error instanceof Error ? error.message : error)
    }
  }

  const readings = (readingsRes.data ?? []) as {
    fridge_log_id: string
    slot_time: string
    value: number | null
    status: Reading['status']
    confirmed_normal: boolean
    is_estimated: boolean
    recorded_at: string
  }[]

  const rank = new Map(customerList.map((c, i) => [c.id, i]))
  const nameOf = new Map(customerList.map((c) => [c.id, c.name]))
  const windowOf = new Map(customerList.map((c) => [c.id, c]))
  const readingMap = new Map<string, Record<string, Reading>>()
  for (const r of readings ?? []) {
    const m = readingMap.get(r.fridge_log_id) ?? {}
    m[slotKey(r.slot_time)] = {
      value: r.value === null ? null : Number(r.value),
      status: r.status,
      confirmed: r.confirmed_normal,
      isEstimated: Boolean(r.is_estimated),
      recordedAt: r.recorded_at ?? null,
    }
    readingMap.set(r.fridge_log_id, m)
  }
  const noteMap = remarkAsOf(notes, date)

  const rows: FridgeRow[] = logList
    .map(({ custom_fields, ...l }) => ({
      ...l,
      long_run: isLongRun(custom_fields),
      broken: isBroken(custom_fields),
      po: poFromFields(custom_fields),
      po_required: Boolean(windowOf.get(l.customer_id)?.po_required),
      set_point: l.set_point === null ? null : Number(l.set_point),
      customer_name: nameOf.get(l.customer_id) ?? '—',
      freeze_window_start: windowOf.get(l.customer_id)?.freeze_window_start?.slice(0, 5) ?? null,
      freeze_window_end: windowOf.get(l.customer_id)?.freeze_window_end?.slice(0, 5) ?? null,
      instant_freeze_stop: Boolean(windowOf.get(l.customer_id)?.instant_freeze_stop),
      isNewToday: l.entry_date === date,
      readings: readingMap.get(l.id) ?? {},
      remark: noteMap.get(l.id) ?? '',
    }))
    .sort((a, b) => {
      if (a.isNewToday !== b.isNewToday) return a.isNewToday ? 1 : -1
      const byCustomer = (rank.get(a.customer_id) ?? 0) - (rank.get(b.customer_id) ?? 0)
      if (byCustomer) return byCustomer
      return a.entry_at.localeCompare(b.entry_at)
    })

  return {
    sheet,
    lastDate,
    lastStatus,
    canOpen: false,
    slots: slots ?? [],
    rows,
    customers: customerList.filter((c) => c.is_active),
  }
}
