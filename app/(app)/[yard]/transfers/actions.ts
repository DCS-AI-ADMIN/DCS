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

function refresh(yard: string) {
  revalidatePath(`/${yard}/transfers`)
  revalidatePath(`/${yard}/fridge`)
  revalidatePath('/overview')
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
    .select('id, transfer_id, cargo_transfers!inner(status, yard_code)')
    .eq('id', input.pairId)
    .maybeSingle<{
      id: string
      transfer_id: string
      cargo_transfers: { status: string; yard_code: string }
    }>()
  if (!pair || pair.cargo_transfers.yard_code !== input.yard) return { error: '搵唔到配對。' }
  if (pair.cargo_transfers.status !== 'draft') return { error: '已確認嘅過貨表唔可以改。' }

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
  refresh(input.yard)
  return { ok: '已儲存配對' }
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

export async function cancelTransfer(yard: string, transferId: string): Promise<ActionResult> {
  const session = await requireUser()
  if (!UUID_RE.test(transferId)) return { error: '過貨表無效。' }
  const supabase = await createClient()
  const { data, error: findError } = await supabase
    .from('cargo_transfers')
    .select('status, yard_code')
    .eq('transfer_id', transferId)
    .maybeSingle<{ status: string; yard_code: string }>()
  if (findError) return dbError(findError)
  if (!data || data.yard_code !== yard) return { error: '搵唔到過貨表。' }
  if (data.status !== 'draft') return { error: '只可以取消草稿。' }

  const { error } = await supabase
    .from('cargo_transfers')
    .update({ status: 'cancelled', updated_at: new Date().toISOString(), updated_by: session.user.id })
    .eq('transfer_id', transferId)
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已取消草稿' }
}
