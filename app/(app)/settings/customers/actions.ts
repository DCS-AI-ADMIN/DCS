'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export type CustomerFormState = { error?: string; ok?: string; savedAt?: number }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const SHORT_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{0,19}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function refreshCustomers() {
  revalidatePath('/settings/customers')
}

function text(formData: FormData, key: string, max = 120) {
  const v = String(formData.get(key) ?? '').trim()
  return v ? v.slice(0, max) : null
}

export async function saveCustomer(_prev: CustomerFormState, formData: FormData): Promise<CustomerFormState> {
  await requireRole('admin')

  const id = text(formData, 'id', 64)
  const name = text(formData, 'name', 60)
  const shortCode = (text(formData, 'short_code', 20) ?? '').toUpperCase()
  const isVip = formData.get('is_vip') === 'on'
  const vipOrderRaw = text(formData, 'vip_order', 6)
  const poRequired = formData.get('po_required') === 'on'
  const emails = (text(formData, 'emails', 1000) ?? '')
    .split(/[\s,;，；]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean)

  if (!name) return { error: '請輸入客戶名稱。' }
  if (!SHORT_CODE_RE.test(shortCode)) return { error: '英文簡寫只可以用大階英文、數字、- 或 _（最多 20 個字）。' }
  const badEmail = emails.find((e) => !EMAIL_RE.test(e))
  if (badEmail) return { error: `電郵格式唔啱：${badEmail}` }

  const windowStart = text(formData, 'freeze_window_start', 5)
  const windowEnd = text(formData, 'freeze_window_end', 5)
  if (Boolean(windowStart) !== Boolean(windowEnd)) return { error: '打凍時段要同時填開始及結束時間。' }
  if (windowStart && (!TIME_RE.test(windowStart) || !TIME_RE.test(windowEnd!))) return { error: '打凍時段時間格式唔啱。' }
  if (windowStart && windowStart === windowEnd) return { error: '打凍時段開始及結束時間不可相同。' }

  let vipOrder: number | null = null
  if (isVip && vipOrderRaw) {
    vipOrder = Number.parseInt(vipOrderRaw, 10)
    if (!Number.isInteger(vipOrder) || vipOrder < 1 || vipOrder > 999) return { error: 'VIP 次序要係 1 至 999。' }
  }

  const row = {
    name,
    short_code: shortCode,
    is_vip: isVip,
    vip_order: isVip ? vipOrder : null,
    print_customer_sheet: formData.get('print_customer_sheet') === 'on',
    print_transfer_sheet: formData.get('print_transfer_sheet') === 'on',
    po_required: poRequired,
    po_requirement: poRequired ? text(formData, 'po_requirement', 200) : null,
    doc_title: text(formData, 'doc_title', 60),
    tel: text(formData, 'tel', 80),
    fax: text(formData, 'fax', 80),
    emails,
    freeze_window_start: windowStart,
    freeze_window_end: windowStart ? windowEnd : null,
    instant_freeze_stop: formData.get('instant_freeze_stop') === 'on',
    is_active: id ? formData.get('is_active') === 'on' : true,
  }

  const supabase = await createClient()
  const { error } = id
    ? await supabase.from('customers').update(row).eq('id', id)
    : await supabase.from('customers').insert(row)

  if (error) {
    console.error('[customers] save failed', error.code, error.message)
    if (error.code === '23505') {
      return { error: error.message.includes('short_code') ? '英文簡寫已經有人用。' : '客戶名稱已經存在。' }
    }
    return { error: '儲存失敗，請再試。' }
  }

  refreshCustomers()
  return { ok: id ? '已儲存' : `已新增 ${name}`, savedAt: Date.now() }
}

/** Hard-delete unused customers; soft-deactivate when fridge/history still references them. */
export async function deleteCustomer(id: string): Promise<CustomerFormState> {
  await requireRole('admin')
  if (!UUID_RE.test(id)) return { error: '搵唔到呢個客戶。' }

  const supabase = await createClient()
  const { data: customer, error: findError } = await supabase
    .from('customers')
    .select('id, name, is_active')
    .eq('id', id)
    .maybeSingle<{ id: string; name: string; is_active: boolean }>()
  if (findError) {
    console.error('[customers] lookup failed', findError.message)
    return { error: '刪除失敗，請再試。' }
  }
  if (!customer) return { error: '搵唔到呢個客戶。' }

  const [{ count: fridgeCount, error: fridgeErr }, { count: sheetCount, error: sheetErr }] =
    await Promise.all([
      supabase
        .from('internal_fridge_logs')
        .select('id', { count: 'exact', head: true })
        .eq('customer_id', id),
      supabase
        .from('customer_fridge_logs')
        .select('id', { count: 'exact', head: true })
        .eq('customer_id', id),
    ])
  if (fridgeErr || sheetErr) {
    console.error('[customers] usage check failed', fridgeErr?.message, sheetErr?.message)
    return { error: '刪除失敗，請再試。' }
  }

  const inUse = (fridgeCount ?? 0) > 0 || (sheetCount ?? 0) > 0
  if (inUse) {
    if (!customer.is_active) {
      return { error: '呢個客戶已有雪櫃／客戶表紀錄，唔可以刪除；已經係停用狀態。' }
    }
    const { error } = await supabase
      .from('customers')
      .update({ is_active: false })
      .eq('id', id)
    if (error) {
      console.error('[customers] deactivate failed', error.message)
      return { error: '停用失敗，請再試。' }
    }
    refreshCustomers()
    return {
      ok: `「${customer.name}」已有紀錄，已改為停用（入場／過貨清單唔會再出現）`,
      savedAt: Date.now(),
    }
  }

  // Nullable FKs — clear so delete is not blocked by old transfers / archived PDFs.
  const { error: transferClearErr } = await supabase
    .from('cargo_transfers')
    .update({ customer_id: null })
    .eq('customer_id', id)
  if (transferClearErr) {
    console.error('[customers] clear transfer fk failed', transferClearErr.message)
    return { error: '刪除失敗，請再試。' }
  }
  const { error: pdfClearErr } = await supabase
    .from('pdf_documents')
    .update({ customer_id: null })
    .eq('customer_id', id)
  if (pdfClearErr) {
    console.error('[customers] clear pdf fk failed', pdfClearErr.message)
    return { error: '刪除失敗，請再試。' }
  }

  const { error } = await supabase.from('customers').delete().eq('id', id)
  if (error) {
    console.error('[customers] delete failed', error.code, error.message)
    if (error.code === '23503') {
      return { error: '呢個客戶仲有關聯紀錄，唔可以刪除；請改為停用。' }
    }
    return { error: '刪除失敗，請再試。' }
  }

  refreshCustomers()
  return { ok: `已刪除「${customer.name}」`, savedAt: Date.now() }
}
