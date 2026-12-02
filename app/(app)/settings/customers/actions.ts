'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export type CustomerFormState = { error?: string; ok?: string; savedAt?: number }

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const SHORT_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{0,19}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/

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

  revalidatePath('/settings/customers')
  return { ok: id ? '已儲存' : `已新增 ${name}`, savedAt: Date.now() }
}
