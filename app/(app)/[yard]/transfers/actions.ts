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
  if (error.code === 'PGRST202' || error.code === '42883') {
    return { error: '伺服器未更新撤回功能，請套用最新 migration 或稍後再試。' }
  }
  if (error.message?.trim()) return { error: error.message }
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
    ...(containerType === 'steel' ? {} : { freeze_choice: 'freeze' as FreezeOption }),
  }))
  const { error: pairError } = await supabase.from('cargo_transfer_pairs').insert(pairs)
  if (pairError) {
    await createAdminClient().from('cargo_transfers').delete().eq('transfer_id', transfer.transfer_id)
    return dbError(pairError)
  }

  refresh(yard)
  return { ok: '已建立過貨草稿（可繼續填，未齊亦可稍後再改）', transferId: transfer.transfer_id }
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
    .select('id, transfer_id, cargo_transfers!inner(status, yard_code, transfer_date, container_type)')
    .eq('id', input.pairId)
    .maybeSingle<{
      id: string
      transfer_id: string
      cargo_transfers: {
        status: string
        yard_code: string
        transfer_date: string
        container_type: TransferContainerType
      }
    }>()
  if (!pair || pair.cargo_transfers.yard_code !== input.yard) return { error: '搵唔到配對。' }
  if (pair.cargo_transfers.status !== 'draft') return { error: '已確認嘅過貨表唔可以改。' }
  const steel = pair.cargo_transfers.container_type === 'steel'
  if (!steel && !['freeze', 'no_freeze'].includes(input.freezeChoice)) return { error: '打凍設定唔啱。' }
  const gate = await requireOpenSheet(supabase, input.yard, pair.cargo_transfers.transfer_date)
  if (gate) return gate

  const { error } = await supabase
    .from('cargo_transfer_pairs')
    .update({
      laden_fridge_log_id: input.ladenFridgeLogId,
      laden_container_no: ladenNo,
      empty_container_no: empty || null,
      freeze_choice: steel ? null : input.freezeChoice,
      set_point: !steel && input.freezeChoice === 'freeze' ? input.setPoint : null,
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
    .select('transfer_id, status, yard_code, quantity, transfer_date, container_type')
    .eq('transfer_id', transferId)
    .maybeSingle<{
      transfer_id: string
      status: string
      yard_code: string
      quantity: number
      transfer_date: string
      container_type: TransferContainerType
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
      ...(transfer.container_type === 'steel' ? {} : { freeze_choice: 'freeze' as FreezeOption }),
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

type RevertTransferRow = {
  status: string
  yard_code: string
  transfer_date: string
  container_type: TransferContainerType
  date_mode: TransferDateMode
}

type RevertPairRow = {
  id: string
  laden_fridge_log_id: string | null
  empty_fridge_log_id: string | null
}

/** Admin rollback used when RPC missing/unavailable; also keeps route_positions from blocking delete. */
async function revertConfirmedTransferAdmin(
  yard: string,
  transferId: string,
  userId: string,
): Promise<ActionResult> {
  const admin = createAdminClient()
  const { data: transfer, error: findError } = await admin
    .from('cargo_transfers')
    .select('status, yard_code, transfer_date, container_type, date_mode')
    .eq('transfer_id', transferId)
    .maybeSingle<RevertTransferRow>()
  if (findError) return dbError(findError)
  if (!transfer || transfer.yard_code !== yard) return { error: '搵唔到過貨表。' }
  if (transfer.status !== 'confirmed') return { error: '只可以撤回已確認過貨。' }

  const linkFridge = transfer.container_type === 'reefer' && transfer.date_mode !== 'before'
  const { data: pairs, error: pairsError } = await admin
    .from('cargo_transfer_pairs')
    .select('id, laden_fridge_log_id, empty_fridge_log_id')
    .eq('transfer_id', transferId)
    .returns<RevertPairRow[]>()
  if (pairsError) return dbError(pairsError)

  if (linkFridge) {
    for (const pair of pairs ?? []) {
      if (pair.empty_fridge_log_id) {
        const { data: emptyLog, error: emptyErr } = await admin
          .from('internal_fridge_logs')
          .select('id, container_no, exit_at, transferred_out')
          .eq('id', pair.empty_fridge_log_id)
          .maybeSingle<{
            id: string
            container_no: string
            exit_at: string | null
            transferred_out: boolean
          }>()
        if (emptyErr) return dbError(emptyErr)
        if (emptyLog) {
          if (emptyLog.exit_at || emptyLog.transferred_out) {
            return { error: `過吉櫃 ${emptyLog.container_no} 已離場／再過貨，唔可以自動撤回` }
          }
          const { count, error: readingErr } = await admin
            .from('temperature_readings')
            .select('id', { count: 'exact', head: true })
            .eq('fridge_log_id', emptyLog.id)
            .not('value', 'is', null)
            .eq('is_estimated', false)
          if (readingErr) return dbError(readingErr)
          if ((count ?? 0) > 0) {
            return { error: `過吉櫃 ${emptyLog.container_no} 已有人手溫度讀數，唔可以自動撤回` }
          }

          // Clear pair FK before deleting empty log (no ON DELETE CASCADE).
          const { error: clearEmptyErr } = await admin
            .from('cargo_transfer_pairs')
            .update({ empty_fridge_log_id: null })
            .eq('id', pair.id)
          if (clearEmptyErr) return dbError(clearEmptyErr)

          // route_positions also has no ON DELETE CASCADE — clear first
          const { error: routeErr } = await admin.from('route_positions').delete().eq('fridge_log_id', emptyLog.id)
          if (routeErr) return dbError(routeErr)
          const { error: readingDelErr } = await admin
            .from('temperature_readings')
            .delete()
            .eq('fridge_log_id', emptyLog.id)
          if (readingDelErr) return dbError(readingDelErr)
          const { error: noteErr } = await admin.from('fridge_daily_notes').delete().eq('fridge_log_id', emptyLog.id)
          if (noteErr) return dbError(noteErr)
          const { error: emptyDelErr } = await admin.from('internal_fridge_logs').delete().eq('id', emptyLog.id)
          if (emptyDelErr) return dbError(emptyDelErr)
        } else {
          const { error: clearEmptyErr } = await admin
            .from('cargo_transfer_pairs')
            .update({ empty_fridge_log_id: null })
            .eq('id', pair.id)
          if (clearEmptyErr) return dbError(clearEmptyErr)
        }
      }

      if (pair.laden_fridge_log_id) {
        const { data: ladenLog, error: ladenErr } = await admin
          .from('internal_fridge_logs')
          .select('id, transferred_out, exit_label, exit_date')
          .eq('id', pair.laden_fridge_log_id)
          .maybeSingle<{
            id: string
            transferred_out: boolean
            exit_label: string | null
            exit_date: string | null
          }>()
        if (ladenErr) return dbError(ladenErr)
        if (
          ladenLog &&
          ladenLog.transferred_out &&
          ladenLog.exit_label === '過貨' &&
          ladenLog.exit_date === transfer.transfer_date
        ) {
          const { error: restoreErr } = await admin
            .from('internal_fridge_logs')
            .update({
              exit_date: null,
              exit_at: null,
              exit_label: null,
              freeze_stop_at: null,
              freeze_stop_manual: false,
              transferred_out: false,
              updated_at: new Date().toISOString(),
              updated_by: userId,
            })
            .eq('id', ladenLog.id)
          if (restoreErr) return dbError(restoreErr)
        }
      }
    }
  }

  const { error: statusErr } = await admin
    .from('cargo_transfers')
    .update({
      status: 'draft',
      updated_at: new Date().toISOString(),
      updated_by: userId,
    })
    .eq('transfer_id', transferId)
    .eq('status', 'confirmed')
  if (statusErr) return dbError(statusErr)
  return { ok: '已撤回確認，變返草稿' }
}

/** Undo confirm → draft (rolls back fridge link when applicable). */
export async function revertTransfer(yard: string, transferId: string): Promise<ActionResult> {
  const session = await requireUser()
  if (!UUID_RE.test(transferId)) return { error: '過貨表無效。' }
  const supabase = await createClient()
  const { data, error: findError } = await supabase
    .from('cargo_transfers')
    .select('status, yard_code, transfer_date')
    .eq('transfer_id', transferId)
    .maybeSingle<{ status: string; yard_code: string; transfer_date: string }>()
  if (findError) return dbError(findError)
  if (!data || data.yard_code !== yard) return { error: '搵唔到過貨表。' }
  if (data.status !== 'confirmed') return { error: '只可以撤回已確認過貨。' }

  const gate = await requireOpenSheet(supabase, yard, data.transfer_date)
  if (gate) return gate

  // Prefer RPC when available; fall back to admin path (missing migration / route FK).
  const { error } = await supabase.rpc('revert_cargo_transfer', { p_transfer_id: transferId })
  if (error) {
    if (error.code === 'P0001' || error.code === '42501') return dbError(error)
    console.error('[transfers] revert rpc failed; using admin fallback', error.code, error.message)
    const fallback = await revertConfirmedTransferAdmin(yard, transferId, session.user.id)
    if (fallback.error) return fallback
  }
  refresh(yard)
  return { ok: '已撤回確認，變返草稿' }
}

/** Void confirmed transfer: revert fridge then hard-delete. */
export async function voidTransfer(yard: string, transferId: string): Promise<ActionResult> {
  const session = await requireUser()
  if (!UUID_RE.test(transferId)) return { error: '過貨表無效。' }
  const supabase = await createClient()
  const { data, error: findError } = await supabase
    .from('cargo_transfers')
    .select('status, yard_code, transfer_date')
    .eq('transfer_id', transferId)
    .maybeSingle<{ status: string; yard_code: string; transfer_date: string }>()
  if (findError) return dbError(findError)
  if (!data || data.yard_code !== yard) return { error: '搵唔到過貨表。' }
  if (data.status !== 'confirmed') return { error: '只可以作廢已確認過貨。' }

  const gate = await requireOpenSheet(supabase, yard, data.transfer_date)
  if (gate) return gate

  const { error: revertError } = await supabase.rpc('revert_cargo_transfer', { p_transfer_id: transferId })
  if (revertError) {
    if (revertError.code === 'P0001' || revertError.code === '42501') return dbError(revertError)
    console.error('[transfers] void revert rpc failed; using admin fallback', revertError.code, revertError.message)
    const fallback = await revertConfirmedTransferAdmin(yard, transferId, session.user.id)
    if (fallback.error) return fallback
  }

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
