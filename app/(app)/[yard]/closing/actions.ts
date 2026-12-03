'use server'

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import type { ActionResult } from '@/lib/fridge-types'
import { persistClosingPdfs } from '@/lib/pdf/persist'
import { createClient } from '@/lib/supabase/server'

function dbError(error: { code?: string; message: string }): ActionResult {
  console.error('[closing] rpc failed', error.code, error.message)
  if (error.code === 'P0001' || error.code === '42501') return { error: error.message }
  return { error: '操作失敗，請再試。' }
}

function refresh(yard: string) {
  revalidatePath(`/${yard}/closing`)
  revalidatePath(`/${yard}/fridge`)
  revalidatePath(`/${yard}/fuel`)
  revalidatePath(`/${yard}/documents`)
  revalidatePath(`/${yard}/readings`, 'layout')
}

export async function finalizeClosing(yard: string, date: string): Promise<ActionResult & { next?: string }> {
  const session = await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  // Ensure 油缸 < 目標時已自動補順差，再埋數封存 PDF。
  await supabase.rpc('sync_auto_fuel_variance', { p_yard: yard, p_date: date })
  const { data, error } = await supabase.rpc('finalize_closing', { p_yard: yard, p_date: date })
  if (error) return dbError(error)

  // Await so serverless doesn't freeze mid-upload.
  const persist = await persistClosingPdfs(yard, date, session.user.id)
  if (persist.errors.length) {
    console.error('[closing] pdf persist partial', yard, date, persist)
    refresh(yard)
    return {
      ok: `已埋數，但 PDF 封存未完成（${persist.errors[0]}）。請去文件庫重新封存。`,
      next: String(data),
    }
  }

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
