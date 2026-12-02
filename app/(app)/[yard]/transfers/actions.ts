'use server'

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { CONTAINER_NO_HINT, isValidContainerNo, normalizeContainerNo } from '@/lib/container-no'
import { ISO_DATE_RE } from '@/lib/dates'
import { NEW_CUSTOMER, type ActionResult } from '@/lib/fridge-types'
import type { FreezeOption, TransferContainerType, TransferDateMode } from '@/lib/transfer-types'

const UUID_RE = /^[0-9a-f-]{36}$/i

function dbError(error: { code?: string; message: string }): ActionResult {
  console.error('[transfers] failed', error.code, error.message)
  if (error.code === 'P0001' || error.code === '42501') return { error: error.message }
  if (error.code === '23505') return { error: '呢隻原重櫃已經配過對。' }
  if (error.code === '23514') return { error: '櫃號格式或者校驗碼唔啱。' }
  return { error: '操作失敗，請再試。' }
}

function refresh(yard: string, scope: 'full' | 'pairs' = 'full') {
  revalidatePath(`/${yard}/transfers`)
  if (scope === 'pairs') return
  revalidatePath(`/${yard}/fridge`)
  revalidatePath('/overview')
}

async function requireOpenSheet(
  supabase: Awaited<ReturnType<typeof createClient>>,
  yard: string,
  date: string,
): Promise<ActionResult | null> {
  const { data: allowed } = await supabase.rpc('can_write_yard', { p_yard: yard })
  if (!allowed) return { error: '你冇權限修改呢個場。' }
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const { error } = await supabase.rpc('assert_sheet_open', { p_yard: yard, p_date: date })
  if (error) return dbError(error)
  return null
}

async function ensureManualCustomer(name: string, userId: string): Promise<{ id?: string; error?: string }> {
  const admin = createAdminClient()
  const { data: existing, error: findError } = await admin
    .from('customers')
    .select('id, is_active')
    .eq('name', name)
    .maybeSingle<{ id: string; is_active: boolean }>()
  if (findError) {
    console.error('[transfers] customer lookup failed', findError.code, findError.message)
    return { error: '操作失敗，請再試。' }
  }
  if (existing) {
    if (!existing.is_active) {
      await admin.from('customers').update({ is_active: true, updated_by: userId }).eq('id', existing.id)
    }
    return { id: existing.id }
  }
  for (let attempt = 0; attempt < 3; attempt++) {
    const shortCode = `M${crypto.randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase()}`
    const { data, error } = await admin
      .from('customers')
      .insert({ name, short_code: shortCode, is_vip: false, created_by: userId, updated_by: userId })
      .select('id')
      .single<{ id: string }>()
    if (data) return { id: data.id }
    if (error?.code !== '23505') {
      console.error('[transfers] customer create failed', error?.code, error?.message)
      return { error: '開唔到客戶，請再試。' }
    }
  }
  return { error: '開唔到客戶，請再試。' }
}

export async function createDraftTransfer(input: {
  yard: string
  date: string
  customerId: string
  customerName: string
  dateMode: TransferDateMode
  containerType: TransferContainerType
  quantity: number
}): Promise<ActionResult & { transferId?: string }> {
  const session = await requireUser()
  const { yard, date, dateMode, containerType } = input
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  if (!['before', 'today', 'after'].includes(dateMode)) return { error: '日期模式唔啱。' }
  if (!['reefer', 'steel'].includes(containerType)) return { error: '櫃型唔啱。' }
  const quantity = Math.floor(input.quantity)
  if (!Number.isFinite(quantity) || quantity < 1 || quantity > 999) return { error: '數量要喺 1 至 999。' }

  let customerId: string | null = null
  let customerName = input.customerName.trim()
  if (input.customerId === NEW_CUSTOMER) {
    if (!customerName) return { error: '請輸入客戶名稱。' }
    const created = await ensureManualCustomer(customerName, session.user.id)
    if (created.error || !created.id) return { error: created.error ?? '開唔到客戶。' }
    customerId = created.id
  } else if (UUID_RE.test(input.customerId)) {
    customerId = input.customerId
    const supabase = await createClient()
    const { data } = await supabase
      .from('customers')
      .select('name')
      .eq('id', customerId)
      .maybeSingle<{ name: string }>()
    if (!data) return { error: '請揀有效客戶。' }
    customerName = data.name
  } else {
    return { error: '請揀客戶。' }
  }

  const supabase = await createClient()
  const gate = await requireOpenSheet(supabase, yard, date)
  if (gate) return gate

  const { data: transfer, error } = await supabase
    .from('cargo_transfers')
    .insert({
      yard_code: yard,
      customer_id: customerId,
      customer_name: customerName,
      transfer_date: date,
      date_mode: dateMode,
      quantity,
      container_type: containerType,
      status: 'draft',
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select('transfer_id')
    .single<{ transfer_id: string }>()
  if (error || !transfer) return dbError(error ?? { message: 'create failed' })

  const pairs = Array.from({ length: quantity }, (_, i) => ({
    transfer_id: transfer.transfer_id,
    pair_no: i + 1,
    freeze_choice: 'freeze' as FreezeOption,
  }))
  const { error: pairError } = await supabase.from('cargo_transfer_pairs').insert(pairs)
  if (pairError) {
    await createAdminClient().from('cargo_transfers').delete().eq('transfer_id', transfer.transfer_id)
    return dbError(pairError)
  }

  refresh(yard)
  return { ok: '已建立過貨草稿', transferId: transfer.transfer_id }
}

export async function saveTransferPair(input: {
  yard: string
  pairId: string
  ladenFridgeLogId: string | null
  ladenContainerNo: string | null
  emptyContainerNo: string
  freezeChoice: FreezeOption
  setPoint: number | null
}): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(input.pairId)) return { error: '配對無效。' }
  if (!['freeze', 'no_freeze'].includes(input.freezeChoice)) return { error: '打凍設定唔啱。' }
  if (input.ladenFridgeLogId && !UUID_RE.test(input.ladenFridgeLogId)) return { error: '原重櫃無效。' }
  if (input.setPoint !== null && (input.setPoint < -40 || input.setPoint > 40)) {
    return { error: 'Set Point 要喺 -40 至 40 之間。' }
  }

  const empty = normalizeContainerNo(input.emptyContainerNo)
  const ladenNo = input.ladenContainerNo ? normalizeContainerNo(input.ladenContainerNo) || null : null
  if (ladenNo && !isValidContainerNo(ladenNo)) {
    return { error: `原重櫃號格式或者校驗碼唔啱。${CONTAINER_NO_HINT}` }
  }
  if (empty && !isValidContainerNo(empty)) {
    return { error: `過吉櫃號格式或者校驗碼唔啱。${CONTAINER_NO_HINT}` }
  }
  const supabase = await createClient()

  const { data: pair } = await supabase
    .from('cargo_transfer_pairs')
    .select('id, transfer_id, cargo_transfers!inner(status, yard_code, transfer_date)')
    .eq('id', input.pairId)
    .maybeSingle<{
      id: string
      transfer_id: string
      cargo_transfers: { status: string; yard_code: string; transfer_date: string }
    }>()
  if (!pair || pair.cargo_transfers.yard_code !== input.yard) return { error: '搵唔到配對。' }
  if (pair.cargo_transfers.status !== 'draft') return { error: '已確認嘅過貨表唔可以改。' }
  const gate = await requireOpenSheet(supabase, input.yard, pair.cargo_transfers.transfer_date)
  if (gate) return gate

  const { error } = await supabase
    .from('cargo_transfer_pairs')
    .update({
      laden_fridge_log_id: input.ladenFridgeLogId,
      laden_container_no: ladenNo,
      empty_container_no: empty || null,
      freeze_choice: input.freezeChoice,
      set_point: input.freezeChoice === 'freeze' ? input.setPoint : null,
    })
    .eq('id', input.pairId)
  if (error) return dbError(error)
  refresh(input.yard, 'pairs')
  return { ok: '已儲存配對' }
}

/** Create a new draft cloning customer / date_mode / container_type / quantity from a source transfer. */
export async function cloneTransferTemplate(input: {
  yard: string
  date: string
  sourceTransferId: string
}): Promise<ActionResult & { transferId?: string }> {
  await requireUser()
  const { yard, date, sourceTransferId } = input
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  if (!UUID_RE.test(sourceTransferId)) return { error: '來源過貨表無效。' }

  const supabase = await createClient()
  const { data: source, error } = await supabase
    .from('cargo_transfers')
    .select('customer_id, customer_name, date_mode, container_type, quantity, yard_code')
    .eq('transfer_id', sourceTransferId)
    .maybeSingle<{
      customer_id: string | null
      customer_name: string
      date_mode: TransferDateMode
      container_type: TransferContainerType
      quantity: number
      yard_code: string
    }>()
  if (error) return dbError(error)
  if (!source || source.yard_code !== yard) return { error: '搵唔到來源過貨表。' }
  if (!source.customer_id) {
    return createDraftTransfer({
      yard,
      date,
      customerId: NEW_CUSTOMER,
      customerName: source.customer_name,
      dateMode: source.date_mode,
      containerType: source.container_type,
      quantity: source.quantity,
    })
  }
  return createDraftTransfer({
    yard,
    date,
    customerId: source.customer_id,
    customerName: source.customer_name,
    dateMode: source.date_mode,
    containerType: source.container_type,
    quantity: source.quantity,
  })
}

/** Clone all confirmed transfers from a source date onto the target date as drafts. */
export async function cloneTransfersFromDate(input: {
  yard: string
  date: string
  fromDate: string
}): Promise<ActionResult> {
  await requireUser()
  const { yard, date, fromDate } = input
  if (!ISO_DATE_RE.test(date) || !ISO_DATE_RE.test(fromDate)) return { error: '日期格式唔啱。' }
  if (date === fromDate) return { error: '唔可以複製同一日。' }

  const supabase = await createClient()
  const { data: sources, error } = await supabase
    .from('cargo_transfers')
    .select('transfer_id, customer_id, customer_name, date_mode, container_type, quantity')
    .eq('yard_code', yard)
    .eq('transfer_date', fromDate)
    .eq('status', 'confirmed')
    .order('transfer_no')
    .returns<
      {
        transfer_id: string
        customer_id: string | null
        customer_name: string
        date_mode: TransferDateMode
        container_type: TransferContainerType
        quantity: number
      }[]
    >()
  if (error) return dbError(error)
  if (!sources?.length) return { error: `${fromDate} 冇已確認過貨可帶入。` }

  let okCount = 0
  for (const source of sources) {
    const result = await createDraftTransfer({
      yard,
      date,
      customerId: source.customer_id ?? NEW_CUSTOMER,
      customerName: source.customer_name,
      dateMode: source.date_mode === 'after' ? 'today' : source.date_mode,
      containerType: source.container_type,
      quantity: source.quantity,
    })
    if (result.error) {
      refresh(yard)
      return { error: `帶入至「${source.customer_name}」失敗：${result.error}` }
    }
    okCount += 1
  }
  refresh(yard)
  return { ok: `已帶入 ${okCount} 張草稿（來自 ${fromDate}）` }
}

export async function adjustTransferQuantity(
  yard: string,
  transferId: string,
  quantity: number,
): Promise<ActionResult> {
  const session = await requireUser()
  if (!UUID_RE.test(transferId)) return { error: '過貨表無效。' }
  const nextQty = Math.floor(quantity)
  if (!Number.isFinite(nextQty) || nextQty < 1 || nextQty > 999) return { error: '數量要喺 1 至 999。' }

  const supabase = await createClient()
  const { data: transfer, error: findError } = await supabase
    .from('cargo_transfers')
    .select('transfer_id, status, yard_code, quantity, transfer_date')
    .eq('transfer_id', transferId)
    .maybeSingle<{
      transfer_id: string
      status: string
      yard_code: string
      quantity: number
      transfer_date: string
    }>()
  if (findError) return dbError(findError)
  if (!transfer || transfer.yard_code !== yard) return { error: '搵唔到過貨表。' }
  if (transfer.status !== 'draft') return { error: '只可以改草稿對數。' }
  const gate = await requireOpenSheet(supabase, yard, transfer.transfer_date)
  if (gate) return gate
  if (transfer.quantity === nextQty) return { ok: '對數無變' }

  const { data: pairs, error: pairsError } = await supabase
    .from('cargo_transfer_pairs')
    .select('id, pair_no')
    .eq('transfer_id', transferId)
    .order('pair_no')
    .returns<{ id: string; pair_no: number }[]>()
  if (pairsError) return dbError(pairsError)

  const current = pairs ?? []
  if (nextQty > current.length) {
    const start = current.length > 0 ? current[current.length - 1]!.pair_no + 1 : 1
    const toAdd = Array.from({ length: nextQty - current.length }, (_, i) => ({
      transfer_id: transferId,
      pair_no: start + i,
      freeze_choice: 'freeze' as FreezeOption,
    }))
    const { error } = await supabase.from('cargo_transfer_pairs').insert(toAdd)
    if (error) return dbError(error)
  } else if (nextQty < current.length) {
    const removeIds = current.slice(nextQty).map((p) => p.id)
    const { error } = await supabase.from('cargo_transfer_pairs').delete().in('id', removeIds)
    if (error) return dbError(error)
  }

  const { error: updateError } = await supabase
    .from('cargo_transfers')
    .update({
      quantity: nextQty,
      updated_at: new Date().toISOString(),
      updated_by: session.user.id,
    })
    .eq('transfer_id', transferId)
    .eq('status', 'draft')
  if (updateError) return dbError(updateError)

  refresh(yard, 'pairs')
  return { ok: `已改為 ${nextQty} 對` }
}

export async function confirmTransfer(yard: string, transferId: string): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(transferId)) return { error: '過貨表無效。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('confirm_cargo_transfer', { p_transfer_id: transferId })
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已確認過貨' }
}

export async function confirmTransfersBatch(
  yard: string,
  transferIds: string[],
): Promise<ActionResult> {
  await requireUser()
  const ids = [...new Set(transferIds.filter((id) => UUID_RE.test(id)))]
  if (ids.length === 0) return { error: '未有可確認草稿。' }

  const supabase = await createClient()
  let okCount = 0
  for (const transferId of ids) {
    const { error } = await supabase.rpc('confirm_cargo_transfer', { p_transfer_id: transferId })
    if (error) {
      refresh(yard)
      return {
        error: okCount > 0
          ? `已確認 ${okCount} 張後失敗：${error.message}`
          : dbError(error).error ?? error.message,
      }
    }
    okCount += 1
  }
  refresh(yard)
  return { ok: `已批次確認 ${okCount} 張過貨` }
}

/** Undo confirm → draft (rolls back fridge link when applicable). */
export async function revertTransfer(yard: string, transferId: string): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(transferId)) return { error: '過貨表無效。' }
  const supabase = await createClient()
  const { data, error: findError } = await supabase
    .from('cargo_transfers')
    .select('status, yard_code')
    .eq('transfer_id', transferId)
    .maybeSingle<{ status: string; yard_code: string }>()
  if (findError) return dbError(findError)
  if (!data || data.yard_code !== yard) return { error: '搵唔到過貨表。' }
  if (data.status !== 'confirmed') return { error: '只可以撤回已確認過貨。' }

  const { error } = await supabase.rpc('revert_cargo_transfer', { p_transfer_id: transferId })
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已撤回確認，變返草稿' }
}

/** Void confirmed transfer: revert fridge then hard-delete. */
export async function voidTransfer(yard: string, transferId: string): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(transferId)) return { error: '過貨表無效。' }
  const supabase = await createClient()
  const { data, error: findError } = await supabase
    .from('cargo_transfers')
    .select('status, yard_code')
    .eq('transfer_id', transferId)
    .maybeSingle<{ status: string; yard_code: string }>()
  if (findError) return dbError(findError)
  if (!data || data.yard_code !== yard) return { error: '搵唔到過貨表。' }
  if (data.status !== 'confirmed') return { error: '只可以作廢已確認過貨。' }

  const { error: revertError } = await supabase.rpc('revert_cargo_transfer', { p_transfer_id: transferId })
  if (revertError) return dbError(revertError)

  const { error } = await createAdminClient()
    .from('cargo_transfers')
    .delete()
    .eq('transfer_id', transferId)
    .eq('yard_code', yard)
    .eq('status', 'draft')
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已作廢過貨' }
}

export async function cancelTransfer(yard: string, transferId: string): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(transferId)) return { error: '過貨表無效。' }
  const supabase = await createClient()
  const { data, error: findError } = await supabase
    .from('cargo_transfers')
    .select('status, yard_code, transfer_date')
    .eq('transfer_id', transferId)
    .maybeSingle<{ status: string; yard_code: string; transfer_date: string }>()
  if (findError) return dbError(findError)
  if (!data || data.yard_code !== yard) return { error: '搵唔到過貨表。' }
  if (data.status !== 'draft') return { error: '只可以取消草稿。' }
  const gate = await requireOpenSheet(supabase, yard, data.transfer_date)
  if (gate) return gate

  // Hard-delete so cancelled drafts leave no row (pairs cascade). Admin client
  // bypasses staff delete RLS on cargo_transfers.
  const { error } = await createAdminClient()
    .from('cargo_transfers')
    .delete()
    .eq('transfer_id', transferId)
    .eq('yard_code', yard)
    .eq('status', 'draft')
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已取消草稿' }
}
