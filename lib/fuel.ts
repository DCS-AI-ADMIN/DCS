import 'server-only'
import { addDays } from '@/lib/dates'
import { resolveConfigNumber } from '@/lib/config'
import { createClient } from '@/lib/supabase/server'
import { fuelPartyCoversYard, type FuelBalance, type FuelLog, type FuelParty } from '@/lib/fuel-types'

function uniqueNames(values: (string | null | undefined)[], limit = 12) {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of values) {
    const name = raw?.trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    out.push(name)
    if (out.length >= limit) break
  }
  return out
}

const FUEL_LOG_SELECT =
  'fuel_log_id, fuel_log_no, day_seq, entry_type, meter_delta, tank_delta, company_name, equipment_label, hour_meter, event_time, vehicle_plate, supplier_name, equipment_company, variance_target, variance_base, note, refill_target, affects_tank'

function normalizeFuelLogs(logs: FuelLog[] | null | undefined) {
  return (logs ?? []).map((l) => ({
    ...l,
    refill_target: l.refill_target ?? null,
    affects_tank: l.affects_tank !== false,
  }))
}

/** Best-effort: writers only; no-op when closed / no fuel activity. */
async function syncFuelVarianceQuiet(yard: string, date: string) {
  const supabase = await createClient()
  const { error } = await supabase.rpc('sync_auto_fuel_variance', { p_yard: yard, p_date: date })
  if (error) console.error('[fuel] sync variance', error.code, error.message)
}

/** Lightweight day snapshot for 埋數頁油表概覽. */
export async function loadFuelOverview(yard: string, date: string) {
  const supabase = await createClient()
  await syncFuelVarianceQuiet(yard, date)

  const [{ data: logs }, { data: balance }] = await Promise.all([
    supabase
      .from('fuel_logs')
      .select(FUEL_LOG_SELECT)
      .eq('yard_code', yard)
      .eq('business_date', date)
      .order('day_seq')
      .returns<FuelLog[]>(),
    supabase
      .from('fuel_daily_balances')
      .select('opening_meter, opening_tank, closing_meter, closing_tank')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .maybeSingle<FuelBalance>(),
  ])

  return { logs: normalizeFuelLogs(logs), balance }
}

export async function loadFuelPage(yard: string, date: string) {
  const supabase = await createClient()
  const historyFrom = addDays(date, -30)

  const { data: sheet } = await supabase
    .from('daily_sheets')
    .select('status, operator_id, operator_name')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .maybeSingle<{ status: 'open' | 'closed'; operator_id: string | null; operator_name: string | null }>()

  if (sheet?.status === 'open') {
    await syncFuelVarianceQuiet(yard, date)
  }

  const [{ data: logs }, { data: balance }, { data: parties }, varianceDefault, { data: history }] =
    await Promise.all([
      supabase
        .from('fuel_logs')
        .select(FUEL_LOG_SELECT)
        .eq('yard_code', yard)
        .eq('business_date', date)
        .order('day_seq')
        .returns<FuelLog[]>(),
      supabase
        .from('fuel_daily_balances')
        .select('opening_meter, opening_tank, closing_meter, closing_tank')
        .eq('yard_code', yard)
        .eq('business_date', date)
        .maybeSingle<FuelBalance>(),
      supabase
        .from('fuel_parties')
        .select('id, kind, name, is_default, yard_codes')
        .eq('is_active', true)
        .order('name')
        .returns<FuelParty[]>(),
      resolveConfigNumber('fuel.variance_target', yard, 150),
      supabase
        .from('fuel_logs')
        .select('entry_type, company_name, supplier_name, equipment_company, equipment_label, fuel_log_no')
        .eq('yard_code', yard)
        .gte('business_date', historyFrom)
        .lte('business_date', date)
        .order('fuel_log_no', { ascending: false })
        .limit(200)
        .returns<
          {
            entry_type: FuelLog['entry_type']
            company_name: string
            supplier_name: string | null
            equipment_company: string | null
            equipment_label: string | null
            fuel_log_no: number
          }[]
        >(),
    ])

  const { data: lastSheet } = await supabase
    .from('daily_sheets')
    .select('business_date, status')
    .eq('yard_code', yard)
    .order('business_date', { ascending: false })
    .limit(1)
    .maybeSingle<{ business_date: string; status: 'open' | 'closed' }>()

  const historyRows = history ?? []
  const todayLogs = logs ?? []

  const lastConsumption =
    [...todayLogs].reverse().find((l) => l.entry_type === 'consumption') ??
    historyRows.find((l) => l.entry_type === 'consumption')
  const lastRefill =
    [...todayLogs].reverse().find((l) => l.entry_type === 'refill') ??
    historyRows.find((l) => l.entry_type === 'refill')

  const activeParties = (parties ?? []).filter((p) => fuelPartyCoversYard(p, yard))
  const partyCompanies = activeParties.filter((p) => p.kind === 'equipment_company').map((p) => p.name)
  const partySuppliers = activeParties.filter((p) => p.kind === 'supplier').map((p) => p.name)
  const partyEquipment = activeParties.filter((p) => p.kind === 'equipment').map((p) => p.name)
  const partyRefillTargets = activeParties.filter((p) => p.kind === 'refill_target').map((p) => p.name)

  const recentCompanies = uniqueNames([
    ...todayLogs.filter((l) => l.entry_type === 'consumption').map((l) => l.company_name).reverse(),
    ...historyRows.filter((l) => l.entry_type === 'consumption').map((l) => l.company_name),
    ...historyRows.map((l) => l.equipment_company),
    ...partyCompanies,
  ])

  const recentSuppliers = uniqueNames([
    ...todayLogs.filter((l) => l.entry_type === 'refill').map((l) => l.supplier_name || l.company_name).reverse(),
    ...historyRows.filter((l) => l.entry_type === 'refill').map((l) => l.supplier_name || l.company_name),
    ...partySuppliers,
  ])

  const recentEquipment = uniqueNames(
    [
      ...partyEquipment,
      ...todayLogs.map((l) => l.equipment_label).reverse(),
      ...historyRows.map((l) => l.equipment_label),
    ],
    40,
  )

  const recentRefillTargets = uniqueNames(
    [
      ...partyRefillTargets,
      ...todayLogs.filter((l) => l.entry_type === 'refill').map((l) => l.refill_target).reverse(),
    ],
    20,
  )

  const defaultCompany =
    lastConsumption?.company_name?.trim() ||
    activeParties.find((p) => p.kind === 'equipment_company' && p.is_default)?.name ||
    '港龍'
  const defaultSupplier =
    (lastRefill?.supplier_name || lastRefill?.company_name)?.trim() ||
    activeParties.find((p) => p.kind === 'supplier' && p.is_default)?.name ||
    '金財'
  const defaultRefillTarget =
    activeParties.find((p) => p.kind === 'refill_target' && p.is_default)?.name ||
    partyRefillTargets.find((n) => n === '大油缸') ||
    partyRefillTargets[0] ||
    '大油缸'

  return {
    sheet,
    lastDate: lastSheet?.business_date ?? null,
    lastStatus: lastSheet?.status ?? null,
    logs: normalizeFuelLogs(todayLogs),
    balance,
    parties: activeParties,
    varianceDefault,
    recentEquipment,
    recentCompanies,
    recentSuppliers,
    recentRefillTargets,
    defaultCompany,
    defaultSupplier,
    defaultRefillTarget,
  }
}
