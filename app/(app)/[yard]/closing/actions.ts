'use server'

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import type { ActionResult } from '@/lib/fridge-types'
import { createClient } from '@/lib/supabase/server'

function dbError(error: { code?: string; message: string }): ActionResult {
  console.error('[closing] rpc failed', error.code, error.message)
  if (error.code === 'P0001' || error.code === '42501') return { error: error.message }
  return { error: '操作失敗，請再試。' }
}

function refresh(yard: string) {
  revalidatePath(`/${yard}/closing`)
  revalidatePath(`/${yard}/fridge`)
  revalidatePath(`/${yard}/readings`, 'layout')
}

export async function finalizeClosing(yard: string, date: string): Promise<ActionResult & { next?: string }> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  const { data, error } = await supabase.rpc('finalize_closing', { p_yard: yard, p_date: date })
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已埋數', next: String(data) }
}

export async function reopenDay(yard: string, date: string): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('reopen_day', { p_yard: yard, p_date: date })
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已重開' }
}
