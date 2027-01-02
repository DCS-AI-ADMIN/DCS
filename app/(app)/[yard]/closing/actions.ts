'use server'

import { revalidatePath } from 'next/cache'
import { canWrite, requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import type { ActionResult } from '@/lib/fridge-types'
import {
  buildEmailDispatchQueue,
  closingMailKey,
  listEmailPickerItems,
  previewClosingEmailPlan,
  type DispatchKind,
} from '@/lib/mail/dispatch'
import { isMailConfigured, sendDayEmailDispatches, sendInterimCustomerSheetEmails } from '@/lib/mail/send'
import {
  countMissingFridgeReadings,
  fillEstimatedReadingsForDay,
  fillEstimatedReadingsUpToAsOf,
} from '@/lib/fridge-fill-estimated'
import { rebuildOpenCustomerSheets } from '@/lib/customer-sheet-interim'
import { persistClosingPdfs } from '@/lib/pdf/persist'
import { createClient } from '@/lib/supabase/server'
import { hkNowAsOf } from '@/lib/customer-sheet-asof'

export type ClosingDispatchItem = {
  id: string
  kind: DispatchKind
  recipient: string
  pdfCount: number
  /** Display label, e.g. 雪櫃表 / 油表 / 客戶雪櫃表 · ABC */
  label: string
  customerId: string | null
}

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

export async function loadClosingMailPreview(yard: string, date: string): Promise<ClosingDispatchItem[]> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return []
  try {
    return await previewClosingEmailPlan(yard, date)
  } catch (err) {
    console.error('[closing] mail preview failed', yard, date, err)
    return []
  }
}

export async function finalizeClosing(
  yard: string,
  date: string,
  input?: { operatorId?: string | null; mailKeys?: string[] },
): Promise<ActionResult & { next?: string; mailNote?: string }> {
  const session = await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()

  if (input?.operatorId) {
    const { error: opError } = await supabase.rpc('set_sheet_operator', {
      p_yard: yard,
      p_date: date,
      p_operator: input.operatorId,
    })
    if (opError) return dbError(opError)
  }

  await supabase.rpc('sync_auto_fuel_variance', { p_yard: yard, p_date: date })
  try {
    const fill = await fillEstimatedReadingsForDay(yard, date)
    if (fill.filled > 0) {
      console.info('[closing] filled estimated readings before close', yard, date, fill)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[closing] fill estimated failed', yard, date, message)
    return { error: '自動數據失敗，未有埋數。請再試。' }
  }
  const { data, error } = await supabase.rpc('finalize_closing', { p_yard: yard, p_date: date })
  if (error) return dbError(error)

  const persist = await persistClosingPdfs(yard, date, session.user.id)
  const wrotePdf = persist.internal || persist.customers > 0 || persist.fuel || persist.transfer
  if (persist.errors.length && !wrotePdf) {
    console.error('[closing] pdf persist failed', yard, date, persist)
    refresh(yard)
    return {
      ok: `已埋數，但 PDF 封存失敗（${persist.errors[0]}）。請去文件庫重新封存。`,
      next: String(data),
      mailNote: `PDF 封存失敗：${persist.errors[0]}。暫時冇附件可寄。`,
    }
  }
  if (persist.errors.length) {
    console.error('[closing] pdf persist partial', yard, date, persist)
  }

  const mailNote = await sendChosenClosingEmails(yard, date, session.user.id, input?.mailKeys ?? [])
  refresh(yard)
  return {
    ok: '已埋數',
    next: String(data),
    mailNote,
  }
}

async function sendChosenClosingEmails(
  yard: string,
  date: string,
  actingUserId: string,
  mailKeys: string[],
) {
  const keys = [...new Set(mailKeys.map(String).filter(Boolean))]
  if (keys.length === 0) return '已略過寄件。'

  if (!(await isMailConfigured(actingUserId))) {
    return '未設定寄件 App Password／Gmail，略過寄件。可稍後喺用戶管理設定後去文件庫寄。'
  }

  try {
    const queue = await buildEmailDispatchQueue(yard, date, { resetSent: true })
    if (queue.planned === 0) return '冇可寄電郵（未有收件人或未開客戶／DCS 電郵設定）。'
    const dispatches = await listEmailPickerItems(yard, date)
    const ids = dispatches
      .filter((item) => keys.includes(closingMailKey(item.kind, item.recipient, item.customerId)) || keys.includes(item.id))
      .map((item) => item.id)
    if (ids.length === 0) return '已略過寄件（所選項目而家未能寄出）。'
    const result = await sendDayEmailDispatches(yard, date, actingUserId, { onlyIds: ids })
    if (!result.configured) return '未設定寄件 App Password／Gmail 環境變數，唔可以寄信。'
    if (result.sent === 0 && result.failed === 0) return '冇可寄嘅選取項目。'
    if (result.failed > 0 && result.sent === 0) return `寄信失敗 ${result.failed} 封，請去文件庫重試。`
    if (result.failed > 0) return `已寄 ${result.sent} 封，失敗 ${result.failed} 封。`
    return `已寄出 ${result.sent} 封。`
  } catch (err) {
    const message = err instanceof Error ? err.message : '建立寄件清單失敗'
    console.error('[closing] email queue failed', yard, date, message)
    return `寄件清單建立失敗：${message}`
  }
}

/** Kept for文件庫 / any leftover client refresh. */
export async function refreshAfterClosing(yard: string): Promise<void> {
  await requireUser()
  refresh(yard)
}

export async function sendSelectedClosingEmails(
  yard: string,
  date: string,
  dispatchIds: string[],
): Promise<ActionResult> {
  const session = await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const ids = [...new Set(dispatchIds.map(String).filter(Boolean))]
  if (ids.length === 0) return { ok: '已略過寄件（未勾選）。' }

  try {
    const result = await sendDayEmailDispatches(yard, date, session.user.id, { onlyIds: ids })
    revalidatePath(`/${yard}/documents`)
    revalidatePath(`/${yard}/closing`)
    if (!result.configured) {
      return { error: '未設定寄件 App Password／Gmail 環境變數，唔可以寄信。' }
    }
    if (result.sent === 0 && result.failed === 0) return { error: '冇可寄嘅選取項目。' }
    if (result.failed > 0 && result.sent === 0) return { error: `寄信失敗 ${result.failed} 封，請去文件庫重試。` }
    if (result.failed > 0) return { ok: `已寄 ${result.sent} 封，失敗 ${result.failed} 封。` }
    return { ok: `已寄出 ${result.sent} 封。` }
  } catch (err) {
    const message = err instanceof Error ? err.message : '寄信失敗'
    console.error('[closing] selected email failed', yard, date, message)
    return { error: message }
  }
}

async function requireOpenInterimSheet(yard: string, date: string) {
  const supabase = await createClient()
  const { data: sheet } = await supabase
    .from('daily_sheets')
    .select('status')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .maybeSingle<{ status: 'open' | 'closed' }>()
  if (!sheet) return { error: '搵唔到當日雪櫃表。' } as const
  if (sheet.status !== 'open') return { error: '已埋數請用正式客戶雪櫃表。' } as const
  return { sheet } as const
}

export async function checkInterimSheetMissing(yard: string, date: string): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const open = await requireOpenInterimSheet(yard, date)
  if ('error' in open) return open
  const asOf = hkNowAsOf()
  const counts = await countMissingFridgeReadings(yard, date, asOf)
  return { missing: counts.missing, lastSlot: counts.lastSlot, asOf }
}

export async function fillInterimEstimatedReadings(yard: string, date: string): Promise<ActionResult> {
  const session = await requireUser()
  if (!canWrite(session.role)) return { error: '冇權限補自動數據。' }
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const open = await requireOpenInterimSheet(yard, date)
  if ('error' in open) return open

  const asOf = hkNowAsOf()
  try {
    const fill = await fillEstimatedReadingsUpToAsOf(yard, date, asOf)
    await rebuildOpenCustomerSheets(yard, date)
    refresh(yard)
    const last = (await countMissingFridgeReadings(yard, date, asOf)).lastSlot
    return {
      ok:
        fill.filled > 0
          ? `已補 ${fill.filled} 格自動數據至 ${last ?? asOf}，之後時段保持空白。`
          : '截至時段冇需要補嘅空白溫度。',
      missing: fill.missingAfter,
      lastSlot: last,
      asOf,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : '補自動數據失敗'
    console.error('[closing] interim fill failed', yard, date, message)
    return { error: '補自動數據失敗，請再試。' }
  }
}

export async function sendInterimCustomerSheet(
  yard: string,
  date: string,
  customerId: string,
  opts?: { fillEstimated?: boolean; skipFillPrompt?: boolean },
): Promise<ActionResult> {
  const session = await requireUser()
  if (!canWrite(session.role)) return { error: '冇權限寄中途客戶雪櫃表。' }
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const open = await requireOpenInterimSheet(yard, date)
  if ('error' in open) return open

  const asOf = hkNowAsOf()
  if (opts?.fillEstimated) {
    const filled = await fillInterimEstimatedReadings(yard, date)
    if (filled.error) return filled
  } else if (!opts?.skipFillPrompt) {
    const counts = await countMissingFridgeReadings(yard, date, asOf)
    if (counts.missing > 0) {
      return {
        error: `截至 ${asOf} 仍欠 ${counts.missing} 格溫度。是否補自動數據至 ${counts.lastSlot ?? asOf}？之後時段保持空白。`,
        needsConfirm: true,
        missing: counts.missing,
        lastSlot: counts.lastSlot,
        asOf,
      }
    }
  }

  try {
    const result = await sendInterimCustomerSheetEmails(yard, date, customerId, session.user.id)
    revalidatePath(`/${yard}/closing`)
    revalidatePath(`/${yard}/documents`)
    if (!result.configured) {
      return { error: '未設定寄件 App Password／Gmail，唔可以寄中途客戶雪櫃表。' }
    }
    if (result.failed > 0 && result.sent === 0) return { error: `中途客戶雪櫃表寄信失敗 ${result.failed} 封。` }
    if (result.failed > 0) return { ok: `已寄 ${result.sent} 封中途客戶雪櫃表，失敗 ${result.failed} 封。` }
    return { ok: `已寄出 ${result.sent} 封中途客戶雪櫃表（截至 ${result.asOf}）。` }
  } catch (err) {
    const message = err instanceof Error ? err.message : '寄信失敗'
    console.error('[closing] interim email failed', yard, date, customerId, message)
    return { error: message }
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
