import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { hkNowRounded, hkToday, slotKey } from '@/lib/dates'
import type { Reading, ReadingStatus } from '@/lib/fridge-types'

export type Bay = {
  code: string
  rowCount: number
  maxTier: number
  firstRowMaxTier: number
  baseRows: number
  extraRows: number
  isTemporary: boolean
}

export type LiveContainer = {
  id: string
  containerNo: string
  customer: string
  setPoint: number | null
  reading?: Reading
}

export type RoutePosition = {
  id: string
  bay: string
  row: number
  tier: number
  sequence: number
  logId: string
  containerNo: string
  customer: string
  setPoint: number | null
  reading?: Reading
}

export type RouteSlot = { key: string; label: string; forced: boolean }

export type RouteData = {
  hasSheet: boolean
  status: 'draft' | 'published' | null
  bays: Bay[]
  positions: RoutePosition[]
  unplaced: LiveContainer[]
  slots: RouteSlot[]
  slot: string | null
  carriedOver: number
}

type LogRow = { id: string; container_no: string; set_point: number | null; customers: { name: string } | null }

export async function loadRoute(
  yard: string,
  date: string,
  options: { slot?: string | null; writer?: boolean } = {},
): Promise<RouteData> {
  const supabase = await createClient()

  const [sheetRes, mapRes] = await Promise.all([
    supabase.from('daily_sheets').select('yard_code').eq('yard_code', yard).eq('business_date', date).maybeSingle(),
    supabase.from('route_maps').select('id, status').eq('yard_code', yard).eq('business_date', date).maybeSingle(),
  ])
  const hasSheet = !!sheetRes.data

  let map = mapRes.data
  let carriedOver = 0
  if (!map && hasSheet && options.writer) {
    const { data: count, error } = await supabase.rpc('prefill_route', { p_yard: yard, p_date: date })
    if (error) console.error('[routes] prefill failed', error.code, error.message)
    carriedOver = Number(count ?? 0)
    const again = await supabase
      .from('route_maps')
      .select('id, status')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .maybeSingle()
    map = again.data
  }

  const [baysRes, liveRes, slotsRes] = await Promise.all([
    supabase
      .from('yard_bays')
      .select('code, row_count, extra_rows, is_temporary, max_tier, first_row_max_tier')
      .eq('yard_code', yard)
      .eq('is_active', true)
      .order('route_order'),
    supabase
      .from('internal_fridge_logs')
      .select('id, container_no, set_point, customers(name)')
      .eq('yard_code', yard)
      .lte('entry_date', date)
      .or(`exit_date.is.null,exit_date.gte.${date}`)
      .order('container_no'),
    supabase
      .from('daily_sheet_slots')
      .select('slot_time, label, forced_label')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .order('sort_order'),
  ])

  const slots: RouteSlot[] = (slotsRes.data ?? []).map((s) => ({
    key: slotKey(s.slot_time),
    label: s.forced_label ?? s.label,
    forced: !!s.forced_label,
  }))
  const slot = pickSlot(slots, date, options.slot)

  const bays: Bay[] = (baysRes.data ?? []).map((b) => ({
    code: b.code,
    rowCount: b.row_count + b.extra_rows,
    maxTier: b.max_tier,
    firstRowMaxTier: b.first_row_max_tier,
    baseRows: b.row_count,
    extraRows: b.extra_rows,
    isTemporary: b.is_temporary,
  }))

  const logRows = (liveRes.data ?? []) as unknown as LogRow[]
  const readingByLog = new Map<string, Reading>()
  if (slot && logRows.length) {
    const { data } = await supabase
      .from('temperature_readings')
      .select('fridge_log_id, value, status, confirmed_normal')
      .eq('business_date', date)
      .eq('slot_time', slot)
      .in(
        'fridge_log_id',
        logRows.map((l) => l.id),
      )
    for (const r of data ?? []) {
      readingByLog.set(r.fridge_log_id, {
        value: r.value === null ? null : Number(r.value),
        status: r.status as ReadingStatus,
        confirmed: r.confirmed_normal,
      })
    }
  }

  const live: LiveContainer[] = logRows.map((l) => ({
    id: l.id,
    containerNo: l.container_no,
    customer: l.customers?.name ?? '',
    setPoint: l.set_point === null ? null : Number(l.set_point),
    reading: readingByLog.get(l.id),
  }))
  const liveById = new Map(live.map((l) => [l.id, l]))

  let positions: RoutePosition[] = []
  if (map) {
    const { data } = await supabase
      .from('route_positions')
      .select('id, bay_code, row_no, tier, sequence, fridge_log_id')
      .eq('route_map_id', map.id)
      .order('sequence')
    positions = (data ?? []).map((p) => {
      const log = liveById.get(p.fridge_log_id)
      return {
        id: p.id,
        bay: p.bay_code,
        row: p.row_no,
        tier: p.tier,
        sequence: p.sequence,
        logId: p.fridge_log_id,
        containerNo: log?.containerNo ?? '（已離場）',
        customer: log?.customer ?? '',
        setPoint: log?.setPoint ?? null,
        reading: log?.reading,
      }
    })
  }

  const placed = new Set(positions.map((p) => p.logId))

  return {
    hasSheet,
    status: (map?.status as RouteData['status']) ?? null,
    bays,
    positions,
    unplaced: live.filter((l) => !placed.has(l.id)),
    slots,
    slot,
    carriedOver,
  }
}

function pickSlot(slots: RouteSlot[], date: string, requested?: string | null) {
  if (!slots.length) return null
  if (requested && slots.some((s) => s.key === requested)) return requested
  const open = slots.filter((s) => !s.forced)
  const pool = open.length ? open : slots
  if (date !== hkToday()) return pool[0].key
  const now = hkNowRounded()
  return (pool.filter((s) => s.key <= now).at(-1) ?? pool[0]).key
}
