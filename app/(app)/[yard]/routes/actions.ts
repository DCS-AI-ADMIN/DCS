'use server'

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import type { ActionResult } from '@/lib/fridge-types'
import { createClient } from '@/lib/supabase/server'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function dbError(error: { code?: string; message: string }): ActionResult {
  console.error('[routes] rpc failed', error.code, error.message)
  if (error.code === 'P0001' || error.code === '42501' || error.code === '23505') {
    return { error: error.code === '23505' ? '呢個位已經有櫃' : error.message }
  }
  return { error: '操作失敗，請再試。' }
}

export async function placeContainer(input: {
  yard: string
  date: string
  bay: string
  row: number
  tier: number
  logId: string
}): Promise<ActionResult> {
  await requireUser()
  const { yard, date, bay, row, tier, logId } = input
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  if (!UUID_RE.test(logId)) return { error: '請揀一隻櫃。' }
  if (!Number.isInteger(row) || !Number.isInteger(tier) || row < 1 || tier < 1 || tier > 9) {
    return { error: '位置唔啱。' }
  }
  const supabase = await createClient()
  const { error } = await supabase.rpc('place_route_position', {
    p_yard: yard,
    p_date: date,
    p_bay: bay,
    p_row: row,
    p_tier: tier,
    p_log_id: logId,
  })
  if (error) return dbError(error)
  revalidatePath(`/${yard}/routes`)
  return { ok: '已擺位' }
}

export async function removePosition(yard: string, id: string): Promise<ActionResult> {
  await requireUser()
  if (!UUID_RE.test(id)) return { error: '搵唔到呢個位。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('remove_route_position', { p_id: id })
  if (error) return dbError(error)
  revalidatePath(`/${yard}/routes`)
  return { ok: '已移走' }
}

export async function setRouteStatus(yard: string, date: string, status: 'draft' | 'published'): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('set_route_status', { p_yard: yard, p_date: date, p_status: status })
  if (error) return dbError(error)
  revalidatePath(`/${yard}/routes`)
  return { ok: status === 'published' ? '已發佈路線圖' : '已改返草稿' }
}
