'use server'

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import type { ActionResult } from '@/lib/fridge-types'
import { buildEmailDispatchQueue } from '@/lib/mail/dispatch'
import { isMailConfigured, sendDayEmailDispatches } from '@/lib/mail/send'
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

  const mailNote = await autoSendClosingEmails(yard, date, session.user.id)
  refresh(yard)
  return { ok: `已埋數${mailNote}`, next: String(data) }
}

/** Queue + send for customers with emails + print flags; yard email gets internal PDF. */
async function autoSendClosingEmails(yard: string, date: string, actingUserId: string) {
  if (!(await isMailConfigured(actingUserId))) {
    return '（未設定用戶寄件 App Password／Gmail 環境變數，略過寄信）'
  }

  try {
    const queue = await buildEmailDispatchQueue(yard, date)
    if (queue.planned === 0) {
      return '（冇可寄電郵：DCS 雪櫃表＋油表，或已開客戶雪櫃／過貨電郵嘅客戶）'
    }

    const send = await sendDayEmailDispatches(yard, date, actingUserId)
    if (!send.configured) return '（未設定用戶寄件 App Password／Gmail 環境變數，略過寄信）'
    if (send.sent === 0 && send.failed === 0) return '（寄件清單已建立，但冇待寄）'
    if (send.failed > 0 && send.sent === 0) return `（電郵全部失敗 ${send.failed} 封，可去文件庫重寄）`
    if (send.failed > 0) return `（已寄電郵 ${send.sent} 封，失敗 ${send.failed} 封）`
    return `（已寄電郵 ${send.sent} 封）`
  } catch (err) {
    const message = err instanceof Error ? err.message : '寄信失敗'
    console.error('[closing] auto email failed', yard, date, message)
    return `（電郵失敗：${message}）`
  }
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
