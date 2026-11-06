import 'server-only'
import { createClient } from '@/lib/supabase/server'

export type Bay = {
  code: string
  rowCount: number
  maxTier: number
  firstRowMaxTier: number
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
}

export type LiveContainer = { id: string; containerNo: string; customer: string }

export type RouteData = {
  hasSheet: boolean
  status: 'draft' | 'published' | null
  bays: Bay[]
  positions: RoutePosition[]
  unplaced: LiveContainer[]
}

type LogRow = { id: string; container_no: string; customers: { name: string } | null }

export async function loadRoute(yard: string, date: string): Promise<RouteData> {
  const supabase = await createClient()

  const [sheetRes, baysRes, mapRes, liveRes] = await Promise.all([
    supabase.from('daily_sheets').select('yard_code').eq('yard_code', yard).eq('business_date', date).maybeSingle(),
    supabase
      .from('yard_bays')
      .select('code, row_count, max_tier, first_row_max_tier')
      .eq('yard_code', yard)
      .eq('is_active', true)
      .order('route_order'),
    supabase.from('route_maps').select('id, status').eq('yard_code', yard).eq('business_date', date).maybeSingle(),
    supabase
      .from('internal_fridge_logs')
      .select('id, container_no, customers(name)')
      .eq('yard_code', yard)
      .lte('entry_date', date)
      .or(`exit_date.is.null,exit_date.gte.${date}`)
      .order('container_no'),
  ])

  const bays: Bay[] = (baysRes.data ?? []).map((b) => ({
    code: b.code,
    rowCount: b.row_count,
    maxTier: b.max_tier,
    firstRowMaxTier: b.first_row_max_tier,
  }))

  const live = ((liveRes.data ?? []) as unknown as LogRow[]).map((l) => ({
    id: l.id,
    containerNo: l.container_no,
    customer: l.customers?.name ?? '',
  }))
  const liveById = new Map(live.map((l) => [l.id, l]))

  let positions: RoutePosition[] = []
  if (mapRes.data) {
    const { data } = await supabase
      .from('route_positions')
      .select('id, bay_code, row_no, tier, sequence, fridge_log_id')
      .eq('route_map_id', mapRes.data.id)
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
      }
    })
  }

  const placed = new Set(positions.map((p) => p.logId))

  return {
    hasSheet: !!sheetRes.data,
    status: (mapRes.data?.status as RouteData['status']) ?? null,
    bays,
    positions,
    unplaced: live.filter((l) => !placed.has(l.id)),
  }
}
