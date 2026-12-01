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
  replaceId?: string
  source?: 'manual' | 'ocr'
  ocrUploadId?: string
}): Promise<ActionResult> {
  await requireUser()
  const { yard, date, bay, row, tier, logId, replaceId, source = 'manual', ocrUploadId } = input
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  if (!UUID_RE.test(logId)) return { error: '請揀一隻櫃。' }
  if (replaceId && !UUID_RE.test(replaceId)) return { error: '搵唔到呢個位。' }
  if (ocrUploadId && !UUID_RE.test(ocrUploadId)) return { error: 'OCR 紀錄唔啱。' }
  if (!Number.isInteger(row) || !Number.isInteger(tier) || row < 1 || tier < 1 || tier > 9) {
    return { error: '位置唔啱。' }
  }
  const supabase = await createClient()
  const place = (id: string) =>
    supabase.rpc('place_route_position', {
      p_yard: yard,
      p_date: date,
      p_bay: bay,
      p_row: row,
      p_tier: tier,
      p_log_id: id,
      p_source: source,
      p_ocr_upload_id: ocrUploadId ?? null,
    })

  let previousLogId: string | null = null
  if (replaceId) {
    const { data: old } = await supabase
      .from('route_positions')
      .select('fridge_log_id, bay_code, row_no, tier')
      .eq('id', replaceId)
      .maybeSingle()
    if (!old || old.bay_code !== bay || old.row_no !== row || old.tier !== tier) {
      return { error: '呢個位已經改咗，請重新整理。' }
    }
    previousLogId = old.fridge_log_id
    const { error: removeError } = await supabase.rpc('remove_route_position', { p_id: replaceId })
    if (removeError) return dbError(removeError)
  }

  const { error } = await place(logId)
  if (error) {
    // Restore the container that was on this line so a failed edit never leaves the slot empty.
    if (previousLogId) await place(previousLogId)
    return dbError(error)
  }
  revalidatePath(`/${yard}/routes`)
  return { ok: replaceId ? '已修改' : '已擺位' }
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

export async function movePosition(input: {
  yard: string
  date: string
  id: string
  bay: string
  row: number
  tier: number
  source?: 'manual' | 'ocr'
  ocrUploadId?: string
}): Promise<ActionResult> {
  await requireUser()
  const { yard, date, id, bay, row, tier, source = 'manual', ocrUploadId } = input
  if (!ISO_DATE_RE.test(date) || !UUID_RE.test(id)) return { error: '資料唔齊。' }
  if (ocrUploadId && !UUID_RE.test(ocrUploadId)) return { error: 'OCR 紀錄唔啱。' }
  if (!Number.isInteger(row) || !Number.isInteger(tier) || row < 1 || tier < 1 || tier > 9) {
    return { error: '位置唔啱。' }
  }
  const supabase = await createClient()
  const { data: old } = await supabase
    .from('route_positions')
    .select('fridge_log_id, bay_code, row_no, tier')
    .eq('id', id)
    .maybeSingle()
  if (!old) return { error: '呢個位已經改咗，請重新整理。' }
  if (old.bay_code === bay && old.row_no === row && old.tier === tier) return { ok: '位置冇變' }

  const { error: removeError } = await supabase.rpc('remove_route_position', { p_id: id })
  if (removeError) return dbError(removeError)

  const place = (b: string, r: number, t: number, src: 'manual' | 'ocr' = 'manual', ocrId?: string) =>
    supabase.rpc('place_route_position', {
      p_yard: yard,
      p_date: date,
      p_bay: b,
      p_row: r,
      p_tier: t,
      p_log_id: old.fridge_log_id,
      p_source: src,
      p_ocr_upload_id: ocrId ?? null,
    })
  const { error } = await place(bay, row, tier, source, ocrUploadId)
  if (error) {
    // Put the container back where it was so a rejected move never loses it from the route.
    await place(old.bay_code, old.row_no, old.tier)
    return dbError(error)
  }
  revalidatePath(`/${yard}/routes`)
  return { ok: `已搬去 ${bay} 第 ${row} 行 ${tier} 樓` }
}

export async function clearRoute(yard: string, date: string): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('clear_route', { p_yard: yard, p_date: date })
  if (error) return dbError(error)
  revalidatePath(`/${yard}/routes`)
  return { ok: `已清除 ${Number(data ?? 0)} 個位` }
}

const BAY_CODE_RE = /^[A-Z0-9-]{1,6}$/

export async function addTempBay(input: {
  yard: string
  code: string
  rows: number
  maxTier: number
  after: string | null
}): Promise<ActionResult> {
  await requireUser()
  const code = input.code.trim().toUpperCase()
  if (!BAY_CODE_RE.test(code)) return { error: '底號只可以用英文字母、數字，最多 6 個字。' }
  if (!Number.isInteger(input.rows) || input.rows < 1 || input.rows > 30) return { error: '行數要喺 1 至 30 之間。' }
  if (!Number.isInteger(input.maxTier) || input.maxTier < 1 || input.maxTier > 9) {
    return { error: '樓數要喺 1 至 9 之間。' }
  }
  if (input.after !== null && !BAY_CODE_RE.test(input.after)) return { error: '揀返插入位置。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('add_temp_bay', {
    p_yard: input.yard,
    p_code: code,
    p_rows: input.rows,
    p_max_tier: input.maxTier,
    p_after: input.after,
  })
  if (error) return dbError(error)
  revalidatePath(`/${input.yard}/routes`)
  return { ok: `已臨時加 ${code} 底` }
}

export async function addTempRow(yard: string, bay: string): Promise<ActionResult> {
  await requireUser()
  if (!BAY_CODE_RE.test(bay)) return { error: '揀返邊個底。' }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('add_temp_row', { p_yard: yard, p_bay: bay })
  if (error) return dbError(error)
  revalidatePath(`/${yard}/routes`)
  return { ok: `${bay} 已臨時加到第 ${Number(data)} 行` }
}

export async function removeTempBay(yard: string, bay: string): Promise<ActionResult> {
  await requireUser()
  if (!BAY_CODE_RE.test(bay)) return { error: '揀返邊個底。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('remove_temp_bay', { p_yard: yard, p_bay: bay })
  if (error) return dbError(error)
  revalidatePath(`/${yard}/routes`)
  return { ok: `已取消 ${bay} 臨時底` }
}

export async function removeTempRow(yard: string, bay: string): Promise<ActionResult> {
  await requireUser()
  if (!BAY_CODE_RE.test(bay)) return { error: '揀返邊個底。' }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('remove_temp_row', { p_yard: yard, p_bay: bay })
  if (error) return dbError(error)
  revalidatePath(`/${yard}/routes`)
  return { ok: `已取消 ${bay} 第 ${Number(data)} 行` }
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
