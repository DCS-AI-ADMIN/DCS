'use server'

import { revalidatePath } from 'next/cache'
import { canWrite, requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import type { ActionResult } from '@/lib/fridge-types'
import { buildEmailDispatchQueue, listEmailPickerItems } from '@/lib/mail/dispatch'
import type { ClosingDispatchItem } from '@/app/(app)/[yard]/closing/actions'
import { isMailConfigured, sendDayEmailDispatches } from '@/lib/mail/send'
import { persistClosingPdfs } from '@/lib/pdf/persist'
import { createClient } from '@/lib/supabase/server'

export async function rearchiveDayPdfs(yard: string, date: string): Promise<ActionResult> {
  const session = await requireUser()
  if (!canWrite(session.role)) return { error: '冇權限重新封存。' }
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }

  const supabase = await createClient()
  const { data: sheet, error } = await supabase
    .from('daily_sheets')
    .select('status')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .maybeSingle<{ status: 'open' | 'closed' }>()

  if (error) {
    console.error('[documents] sheet lookup failed', error.message)
    return { error: '讀取雪櫃表失敗。' }
  }
  if (!sheet) return { error: '搵唔到當日雪櫃表。' }
  if (sheet.status !== 'closed') return { error: '未埋數嘅日子唔使封存；埋數時會自動產出。' }

  const result = await persistClosingPdfs(yard, date, session.user.id)
  if (result.errors.length && !result.internal && result.customers === 0) {
    return { error: `封存失敗：${result.errors[0]}` }
  }

  revalidatePath(`/${yard}/documents`)
  if (result.errors.length) {
    return { ok: `已部分封存（內部 ${result.internal ? 'OK' : '失敗'}，客戶 ${result.customers}），請睇 log。` }
  }
  return { ok: `已重新封存（內部 ${result.internal ? '1' : '0'}，客戶 ${result.customers}）。` }
}

/** Build the day's mail rows, then return the same checklist used after 埋數. Does not send. */
export async function openDayEmailPicker(
  yard: string,
  date: string,
): Promise<ActionResult & { dispatches?: ClosingDispatchItem[]; mailNote?: string }> {
  const session = await requireUser()
  if (!canWrite(session.role)) return { error: '冇權限建立寄件清單。' }
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }

  if (!(await isMailConfigured(session.user.id))) {
    return {
      dispatches: [],
      mailNote: '未設定寄件 App Password／Gmail，略過寄件。可稍後喺用戶管理設定後再寄。',
    }
  }

  try {
    const queue = await buildEmailDispatchQueue(yard, date)
    const dispatches = await listEmailPickerItems(yard, date)
    revalidatePath(`/${yard}/documents`)
    if (queue.planned === 0 && dispatches.length === 0) {
      return { dispatches: [], mailNote: '冇可寄電郵（未有收件人或未開客戶／DCS 電郵設定）。' }
    }
    if (dispatches.length === 0) {
      return { dispatches, mailNote: '寄件清單建立後仍然冇待寄項目。' }
    }
    const mailNote = queue.legacyBundle
      ? '資料庫尚未套用 migration 068：清單已分開勾選，但請儘快喺 Supabase 執行 068_email_dispatches_per_customer.sql。'
      : undefined
    return { dispatches, mailNote }
  } catch (err) {
    const message = err instanceof Error ? err.message : '建立寄件清單失敗。'
    console.error('[documents] email picker failed', yard, date, message)
    return { error: message }
  }
}

export async function buildDayEmailQueue(yard: string, date: string): Promise<ActionResult> {
  const session = await requireUser()
  if (!canWrite(session.role)) return { error: '冇權限建立寄件清單。' }
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }

  try {
    const result = await buildEmailDispatchQueue(yard, date)
    revalidatePath(`/${yard}/documents`)
    if (result.planned === 0) return { error: '冇可用收件人（場電郵／客戶 emails 或 print 設定）。' }
    return {
      ok: `寄件清單：新增 ${result.created}，更新 ${result.refreshed}，已寄略過 ${result.skippedSent}（共計劃 ${result.planned}）。`,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : '建立寄件清單失敗。'
    console.error('[documents] email queue failed', yard, date, message)
    return { error: message }
  }
}

export async function sendDayEmails(yard: string, date: string): Promise<ActionResult> {
  const session = await requireUser()
  if (!canWrite(session.role)) return { error: '冇權限寄信。' }
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }

  try {
    const result = await sendDayEmailDispatches(yard, date, session.user.id)
    revalidatePath(`/${yard}/documents`)
    if (!result.configured) {
      return {
        error:
          '未設定寄件 App Password。請喺用戶管理填 Gmail 寄件電郵＋16 位應用程式密碼，或設定 GMAIL_USER／GMAIL_APP_PASSWORD。',
      }
    }
    if (result.sent === 0 && result.failed === 0) {
      return { error: '冇待寄／失敗嘅寄件可以送出。請先建立寄件清單。' }
    }
    if (result.failed > 0 && result.sent === 0) {
      return { error: `寄信失敗 ${result.failed} 封，請睇寄件清單錯誤。` }
    }
    if (result.failed > 0) {
      return { ok: `已寄 ${result.sent} 封，失敗 ${result.failed} 封。` }
    }
    return { ok: `已寄出 ${result.sent} 封。` }
  } catch (err) {
    const message = err instanceof Error ? err.message : '寄信失敗。'
    console.error('[documents] email send failed', yard, date, message)
    return { error: message }
  }
}
