import 'server-only'
import { createClient } from '@/lib/supabase/server'
import type { CustomerOption } from '@/lib/fridge-types'
import type { CargoTransfer, LadenCandidate, TransferPair } from '@/lib/transfer-types'

type TransferRow = Omit<CargoTransfer, 'pairs'>

export async function loadTransfersPage(yard: string, date: string) {
  const supabase = await createClient()

  const [{ data: transfers }, { data: customers }, { data: laden }, { data: sheet }] = await Promise.all([
    supabase
      .from('cargo_transfers')
      .select(
        'transfer_id, transfer_no, yard_code, customer_id, customer_name, transfer_date, date_mode, quantity, container_type, status',
      )
      .eq('yard_code', yard)
      .eq('transfer_date', date)
      .neq('status', 'cancelled')
      .order('transfer_no', { ascending: false })
      .returns<TransferRow[]>(),
    supabase
      .from('customers')
      .select('id, name')
      .eq('is_active', true)
      .order('name')
      .returns<CustomerOption[]>(),
    supabase
      .from('internal_fridge_logs')
      .select('id, container_no, customer_id, set_point, customers(name)')
      .eq('yard_code', yard)
      .is('exit_at', null)
      .eq('transferred_out', false)
      .order('container_no')
      .returns<
        {
          id: string
          container_no: string
          customer_id: string
          set_point: number | null
          customers: { name: string } | null
        }[]
      >(),
    supabase
      .from('daily_sheets')
      .select('status')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .maybeSingle<{ status: 'open' | 'closed' }>(),
  ])

  const transferList = transfers ?? []
  const ids = transferList.map((t) => t.transfer_id)
  const { data: pairs } =
    ids.length === 0
      ? { data: [] as (TransferPair & { transfer_id: string })[] }
      : await supabase
          .from('cargo_transfer_pairs')
          .select(
            'id, transfer_id, pair_no, laden_container_no, laden_fridge_log_id, empty_container_no, freeze_choice, set_point, empty_fridge_log_id',
          )
          .in('transfer_id', ids)
          .order('pair_no')
          .returns<(TransferPair & { transfer_id: string })[]>()

  const byTransfer = new Map<string, TransferPair[]>()
  for (const p of pairs ?? []) {
    const list = byTransfer.get(p.transfer_id) ?? []
    list.push({
      id: p.id,
      pair_no: p.pair_no,
      laden_container_no: p.laden_container_no,
      laden_fridge_log_id: p.laden_fridge_log_id,
      empty_container_no: p.empty_container_no,
      freeze_choice: p.freeze_choice,
      set_point: p.set_point,
      empty_fridge_log_id: p.empty_fridge_log_id,
    })
    byTransfer.set(p.transfer_id, list)
  }

  const list: CargoTransfer[] = transferList.map((t) => ({
    ...t,
    pairs: byTransfer.get(t.transfer_id) ?? [],
  }))

  // Keep already-picked laden in the list so UI can still resolve labels after save/refresh.
  // Client excludes used IDs per-pair when building options.
  const ladenCandidates: LadenCandidate[] = (laden ?? []).map((l) => ({
    id: l.id,
    container_no: l.container_no,
    customer_id: l.customer_id,
    customer_name: l.customers?.name ?? '',
    set_point: l.set_point,
  }))

  const { data: lastSheet } = await supabase
    .from('daily_sheets')
    .select('business_date, status')
    .eq('yard_code', yard)
    .order('business_date', { ascending: false })
    .limit(1)
    .maybeSingle<{ business_date: string; status: 'open' | 'closed' }>()

  return {
    transfers: list,
    customers: customers ?? [],
    ladenCandidates,
    sheetStatus: sheet?.status ?? null,
    lastDate: lastSheet?.business_date ?? null,
    lastStatus: lastSheet?.status ?? null,
  }
}
