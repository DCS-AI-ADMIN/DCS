import 'server-only'
import { createClient } from '@/lib/supabase/server'

export type CellSource = 'actual' | 'confirmed' | 'estimated' | 'set_point' | 'previous' | 'no_source' | 'label' | 'blank'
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
  rows: { id: string; containerNo: string; cells: Record<string, CustomerCell> }[]
}

export type ClosingData = {
  sheet: { status: 'open' | 'closed'; closed_at: string | null; operator_name: string | null } | null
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

export async function loadClosing(yard: string, date: string, runCheck: boolean): Promise<ClosingData> {
  const supabase = await createClient()

  const [{ data: sheet }, { data: slotRows }] = await Promise.all([
    supabase
      .from('daily_sheets')
      .select('status, closed_at, operator_name')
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
      if (!sheet.operator_name?.trim()) {
        check = {
          ...check,
          blockers: ['未揀使用者名稱，請返雪櫃表或油表上方揀使用者', ...check.blockers],
        }
      }
    }
  }

  const { data: logs } = await supabase
    .from('customer_fridge_logs')
    .select('id, container_no, readings, customer:customers(id, name, short_code, is_vip, vip_order, print_customer_sheet)')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .order('container_no')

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
    const readings = (log.readings ?? {}) as Record<string, CustomerCell | string>
    const cells: Record<string, CustomerCell> = {}
    for (const [k, v] of Object.entries(readings)) {
      if (!k.startsWith('_') && typeof v === 'object') cells[k] = v
    }
    group.rows.push({ id: log.id, containerNo: log.container_no, cells })
  }

  const customers = [...byCustomer.values()]
    .sort((a, b) => a.order[0] - b.order[0] || a.order[1] - b.order[1] || a.name.localeCompare(b.name, 'zh-HK'))
    .map(({ order: _order, ...rest }) => rest)

  return { sheet: sheet as ClosingData['sheet'], slots, check, checkError, customers }
}
