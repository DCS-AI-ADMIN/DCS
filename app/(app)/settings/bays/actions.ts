'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'

export type BayConfirm = { count: number; key: string; at: number }
export type BayFormState = { error?: string; ok?: string; savedAt?: number; confirm?: BayConfirm }

function intField(formData: FormData, key: string) {
  const raw = String(formData.get(key) ?? '').trim()
  return /^\d+$/.test(raw) ? Number(raw) : NaN
}

function readSize(formData: FormData) {
  const rowCount = intField(formData, 'row_count')
  const maxTier = intField(formData, 'max_tier')
  const firstRowMaxTier = intField(formData, 'first_row_max_tier')
  let error: string | undefined
  if (!Number.isInteger(rowCount) || rowCount < 1 || rowCount > 30) error = '行數要係 1–30。'
  else if (!Number.isInteger(maxTier) || maxTier < 1 || maxTier > 9) error = '最高樓數要係 1–9。'
  else if (!Number.isInteger(firstRowMaxTier) || firstRowMaxTier < 1 || firstRowMaxTier > maxTier)
    error = '第 1 行樓數要係 1 至最高樓數之間。'
  return { rowCount, maxTier, firstRowMaxTier, error }
}

function revalidateYard(yard: string) {
  revalidatePath('/settings/bays')
  revalidatePath(`/${yard}/routes`, 'layout')
}

export async function saveBayDefaults(_prev: BayFormState, formData: FormData): Promise<BayFormState> {
  await requireRole('admin')

  const yard = String(formData.get('yard') ?? '').trim()
  const code = String(formData.get('code') ?? '').trim()
  if (!yard || !code) return { error: '搵唔到呢個底。' }
  const { rowCount, maxTier, firstRowMaxTier, error: sizeError } = readSize(formData)
  if (sizeError) return { error: sizeError }

  const supabase = await createClient()
  const key = `${rowCount}-${maxTier}-${firstRowMaxTier}`

  if (formData.get('confirm') !== '1') {
    const { data: count, error } = await supabase.rpc('admin_bay_overflow_count', {
      p_yard: yard,
      p_code: code,
      p_rows: rowCount,
      p_max_tier: maxTier,
      p_first_tier: firstRowMaxTier,
    })
    if (error) return { error: error.message }
    if (Number(count) > 0) return { confirm: { count: Number(count), key, at: Date.now() } }
  }

  const { data: removed, error } = await supabase.rpc('admin_save_bay', {
    p_yard: yard,
    p_code: code,
    p_rows: rowCount,
    p_max_tier: maxTier,
    p_first_tier: firstRowMaxTier,
  })
  if (error) return { error: error.message }

  revalidateYard(yard)
  const n = Number(removed ?? 0)
  return { ok: n > 0 ? `已儲存，${n} 隻櫃已移出路線圖（轉為未有櫃位）` : '已儲存', savedAt: Date.now() }
}

export async function removeBay(_prev: BayFormState, formData: FormData): Promise<BayFormState> {
  await requireRole('admin')

  const yard = String(formData.get('yard') ?? '').trim()
  const code = String(formData.get('code') ?? '').trim()
  if (!yard || !code) return { error: '搵唔到呢個底。' }

  const supabase = await createClient()

  if (formData.get('confirm') !== '1') {
    const { data: count, error } = await supabase.rpc('admin_bay_overflow_count', {
      p_yard: yard,
      p_code: code,
      p_rows: null,
      p_max_tier: null,
      p_first_tier: null,
    })
    if (error) return { error: error.message }
    return { confirm: { count: Number(count ?? 0), key: 'remove', at: Date.now() } }
  }

  const { error } = await supabase.rpc('admin_remove_bay', { p_yard: yard, p_code: code })
  if (error) return { error: error.message }

  revalidateYard(yard)
  return { ok: '已刪除', savedAt: Date.now() }
}

export async function addBay(_prev: BayFormState, formData: FormData): Promise<BayFormState> {
  await requireRole('admin')

  const yard = String(formData.get('yard') ?? '').trim()
  const code = String(formData.get('code') ?? '')
    .trim()
    .toUpperCase()
  const after = String(formData.get('after') ?? '').trim()
  if (!yard) return { error: '搵唔到呢個場。' }
  if (!/^[A-Z0-9-]{1,6}$/.test(code)) return { error: '底號只可以用英文字母、數字，最多 6 個字。' }
  const { rowCount, maxTier, firstRowMaxTier, error: sizeError } = readSize(formData)
  if (sizeError) return { error: sizeError }

  const supabase = await createClient()
  const { error } = await supabase.rpc('admin_add_bay', {
    p_yard: yard,
    p_code: code,
    p_rows: rowCount,
    p_max_tier: maxTier,
    p_first_tier: firstRowMaxTier,
    p_after: after || null,
  })
  if (error) return { error: error.message }

  revalidateYard(yard)
  return { ok: `已加入 ${code}`, savedAt: Date.now() }
}
