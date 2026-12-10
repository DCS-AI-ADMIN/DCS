'use server'

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import type { ActionResult } from '@/lib/fridge-types'
import { createClient } from '@/lib/supabase/server'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BAY_CODE_RE = /^[A-Z0-9-]{1,6}$/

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
  /** Position id when this container is already placed somewhere else and should move. */
  fromId?: string
  source?: 'manual' | 'ocr'
  ocrUploadId?: string
}): Promise<ActionResult> {
  await requireUser()
  const { yard, date, bay, row, tier, logId, replaceId, fromId, source = 'manual', ocrUploadId } = input
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  if (!UUID_RE.test(logId)) return { error: '請揀一隻櫃。' }
  if (replaceId && !UUID_RE.test(replaceId)) return { error: '搵唔到呢個位。' }
  if (fromId && !UUID_RE.test(fromId)) return { error: '搵唔到原來位置。' }
  if (ocrUploadId && !UUID_RE.test(ocrUploadId)) return { error: 'OCR 紀錄唔啱。' }
  if (!Number.isInteger(row) || !Number.isInteger(tier) || row < 1 || tier < 1 || tier > 9) {
    return { error: '位置唔啱。' }
  }
  if (fromId && replaceId && fromId === replaceId) return { ok: '位置冇變' }

  const supabase = await createClient()
  const placeAt = (b: string, r: number, t: number, id: string) =>
    supabase.rpc('place_route_position', {
      p_yard: yard,
      p_date: date,
      p_bay: b,
      p_row: r,
      p_tier: t,
      p_log_id: id,
      p_source: source,
      p_ocr_upload_id: ocrUploadId ?? null,
    })

  let displacedLogId: string | null = null
  if (replaceId) {
    const { data: old } = await supabase
      .from('route_positions')
      .select('fridge_log_id, bay_code, row_no, tier')
      .eq('id', replaceId)
      .maybeSingle()
    if (!old || old.bay_code !== bay || old.row_no !== row || old.tier !== tier) {
      return { error: '呢個位已經改咗，請重新整理。' }
    }
    if (old.fridge_log_id === logId) return { ok: '位置冇變' }
    displacedLogId = old.fridge_log_id
    const { error: removeError } = await supabase.rpc('remove_route_position', { p_id: replaceId })
    if (removeError) return dbError(removeError)
  }

  let origin: { bay: string; row: number; tier: number } | null = null
  if (fromId) {
    const { data: from } = await supabase
      .from('route_positions')
      .select('fridge_log_id, bay_code, row_no, tier')
      .eq('id', fromId)
      .maybeSingle()
    if (!from || from.fridge_log_id !== logId) {
      if (displacedLogId) await placeAt(bay, row, tier, displacedLogId)
      return { error: '呢隻櫃已經唔喺原位，請重新整理。' }
    }
    if (from.bay_code === bay && from.row_no === row && from.tier === tier) {
      if (displacedLogId) await placeAt(bay, row, tier, displacedLogId)
      return { ok: '位置冇變' }
    }
    origin = { bay: from.bay_code, row: from.row_no, tier: from.tier }
    const { error: removeError } = await supabase.rpc('remove_route_position', { p_id: fromId })
    if (removeError) {
      if (displacedLogId) await placeAt(bay, row, tier, displacedLogId)
      return dbError(removeError)
    }
  }

  const { error } = await placeAt(bay, row, tier, logId)
  if (error) {
    if (origin) await placeAt(origin.bay, origin.row, origin.tier, logId)
    if (displacedLogId) await placeAt(bay, row, tier, displacedLogId)
    return dbError(error)
  }
  revalidatePath(`/${yard}/routes`)
  return { ok: origin ? '已搬位' : replaceId ? '已修改' : '已擺位' }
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

export async function clearRouteArea(input: {
  yard: string
  date: string
  bay: string
  row?: number | null
}): Promise<ActionResult> {
  await requireUser()
  const { yard, date, bay } = input
  const row = input.row ?? null
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  if (!BAY_CODE_RE.test(bay)) return { error: '揀返邊個底。' }
  if (row !== null && (!Number.isInteger(row) || row < 1 || row > 30)) return { error: '行數唔啱。' }

  const supabase = await createClient()
  const area = row == null ? `${bay} 底` : `${bay} 第 ${row} 行`
  const { data, error } = await supabase.rpc('clear_route_area', {
    p_yard: yard,
    p_date: date,
    p_bay: bay,
    p_row: row,
  })
  if (!error) {
    revalidatePath(`/${yard}/routes`)
    return { ok: `已清除 ${area} ${Number(data ?? 0)} 個位` }
  }
  // The one-shot function arrives with migration 075. Until then, remove each position.
  if (error.code !== 'PGRST202' && !/clear_route_area/i.test(error.message)) return dbError(error)

  const { data: map, error: mapError } = await supabase
    .from('route_maps')
    .select('id')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .maybeSingle()
  if (mapError) return dbError(mapError)
  if (!map) return { ok: `已清除 ${area} 0 個位` }

  let query = supabase.from('route_positions').select('id').eq('route_map_id', map.id).eq('bay_code', bay)
  if (row !== null) query = query.eq('row_no', row)
  const { data: rows, error: listError } = await query
  if (listError) return dbError(listError)
  for (const pos of rows ?? []) {
    const { error: removeError } = await supabase.rpc('remove_route_position', { p_id: pos.id })
    if (removeError) return dbError(removeError)
  }
  revalidatePath(`/${yard}/routes`)
  return { ok: `已清除 ${area} ${(rows ?? []).length} 個位` }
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
