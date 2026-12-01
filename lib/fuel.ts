import 'server-only'
import { resolveConfigNumber } from '@/lib/config'
import { createClient } from '@/lib/supabase/server'
import type { FuelBalance, FuelLog, FuelParty } from '@/lib/fuel-types'

export async function loadFuelPage(yard: string, date: string) {
  const supabase = await createClient()

  const [{ data: sheet }, { data: logs }, { data: balance }, { data: parties }, varianceDefault] =
    await Promise.all([
      supabase
        .from('daily_sheets')
        .select('status, operator_name')
        .eq('yard_code', yard)
        .eq('business_date', date)
        .maybeSingle<{ status: 'open' | 'closed'; operator_name: string | null }>(),
      supabase
        .from('fuel_logs')
        .select(
          'fuel_log_id, fuel_log_no, entry_type, meter_delta, tank_delta, company_name, equipment_label, hour_meter, event_time, supplier_name, equipment_company, variance_target, variance_base, note',
        )
        .eq('yard_code', yard)
        .eq('business_date', date)
        .order('fuel_log_no')
        .returns<FuelLog[]>(),
      supabase
        .from('fuel_daily_balances')
        .select('opening_meter, opening_tank, closing_meter, closing_tank')
        .eq('yard_code', yard)
        .eq('business_date', date)
        .maybeSingle<FuelBalance>(),
      supabase
        .from('fuel_parties')
        .select('id, kind, name, is_default')
        .eq('is_active', true)
        .order('name')
        .returns<FuelParty[]>(),
      resolveConfigNumber('fuel.variance_target', yard, null),
    ])

  const { data: lastSheet } = await supabase
    .from('daily_sheets')
    .select('business_date')
    .eq('yard_code', yard)
    .order('business_date', { ascending: false })
    .limit(1)
    .maybeSingle<{ business_date: string }>()

  const recentEquipment = [
    ...new Set(
      (logs ?? [])
        .map((l) => l.equipment_label?.trim())
        .filter((v): v is string => Boolean(v)),
    ),
  ].slice(0, 20)

  return {
    sheet,
    lastDate: lastSheet?.business_date ?? null,
    logs: logs ?? [],
    balance,
    parties: parties ?? [],
    varianceDefault,
    recentEquipment,
  }
}
