'use server'

import { revalidatePath } from 'next/cache'
import { requireRole } from '@/lib/auth'
import { hkToday } from '@/lib/dates'
import { createClient } from '@/lib/supabase/server'

export type BayFormState = { error?: string; ok?: string; savedAt?: number }

function intField(formData: FormData, key: string) {
  const raw = String(formData.get(key) ?? '').trim()
  return /^\d+$/.test(raw) ? Number(raw) : NaN
}

export async function saveBayDefaults(_prev: BayFormState, formData: FormData): Promise<BayFormState> {
  await requireRole('admin')

  const yard = String(formData.get('yard') ?? '').trim()
  const code = String(formData.get('code') ?? '').trim()
  const rowCount = intField(formData, 'row_count')
  const maxTier = intField(formData, 'max_tier')
  const firstRowMaxTier = intField(formData, 'first_row_max_tier')

  if (!yard || !code) return { error: '搵唔到呢個底。' }
  if (!Number.isInteger(rowCount) || rowCount < 1 || rowCount > 30) return { error: '行數要係 1–30。' }
  if (!Number.isInteger(maxTier) || maxTier < 1 || maxTier > 9) return { error: '最高樓數要係 1–9。' }
  if (!Number.isInteger(firstRowMaxTier) || firstRowMaxTier < 1 || firstRowMaxTier > maxTier)
    return { error: '第 1 行樓數要係 1 至最高樓數之間。' }

  const supabase = await createClient()

  const { data: bay } = await supabase
    .from('yard_bays')
    .select('extra_rows')
    .eq('yard_code', yard)
    .eq('code', code)
    .maybeSingle()
  if (!bay) return { error: '搵唔到呢個底。' }
  const totalRows = rowCount + Number(bay.extra_rows ?? 0)

  // Block shrinking below containers already placed on today's or future route maps.
  const { data: placed, error: placedError } = await supabase
    .from('route_positions')
    .select('row_no, tier, route_maps!inner(business_date)')
    .eq('yard_code', yard)
    .eq('bay_code', code)
    .gte('route_maps.business_date', hkToday())
  if (placedError) return { error: placedError.message }

  const conflict = (placed ?? []).find(
    (p) => p.row_no > totalRows || p.tier > maxTier || (p.row_no === 1 && p.tier > firstRowMaxTier),
  )
  if (conflict)
    return { error: `路線圖已有櫃放喺第 ${conflict.row_no} 行第 ${conflict.tier} 樓，請先移走先再收細。` }

  const { error } = await supabase
    .from('yard_bays')
    .update({ row_count: rowCount, max_tier: maxTier, first_row_max_tier: firstRowMaxTier })
    .eq('yard_code', yard)
    .eq('code', code)
  if (error) return { error: error.message }

  revalidatePath('/settings/bays')
  revalidatePath(`/${yard}/routes`, 'layout')
  return { ok: '已儲存', savedAt: Date.now() }
}
