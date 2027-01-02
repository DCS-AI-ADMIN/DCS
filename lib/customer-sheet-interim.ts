import 'server-only'
import { canWrite, getSession } from '@/lib/auth'
import { hkNowAsOf, parseAsOfTime } from '@/lib/customer-sheet-asof'
import { createClient } from '@/lib/supabase/server'

export async function loadSheetStatus(yard: string, date: string) {
  const supabase = await createClient()
  const { data } = await supabase
    .from('daily_sheets')
    .select('status')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .maybeSingle<{ status: 'open' | 'closed' }>()
  return data?.status ?? null
}

/** Rebuild customer JSON for an open day so interim sheets use the latest readings. */
export async function rebuildOpenCustomerSheets(yard: string, date: string) {
  const session = await getSession()
  if (!session?.role || !canWrite(session.role)) return
  const status = await loadSheetStatus(yard, date)
  if (status !== 'open') return
  const supabase = await createClient()
  const { error } = await supabase.rpc('rebuild_customer_fridge_logs', {
    p_yard: yard,
    p_date: date,
  })
  if (error) {
    console.error('[customer-sheet.interim] rebuild failed', yard, date, error.message)
    throw error
  }
}

export async function resolveCustomerSheetAsOf(
  yard: string,
  date: string,
  rawAsOf?: string | null,
) {
  const status = await loadSheetStatus(yard, date)
  if (status !== 'open') return null
  return parseAsOfTime(rawAsOf) ?? hkNowAsOf()
}
