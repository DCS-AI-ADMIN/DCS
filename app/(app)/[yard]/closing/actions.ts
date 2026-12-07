'use server'

import { revalidatePath } from 'next/cache'
import { requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import type { ActionResult } from '@/lib/fridge-types'
import {
  buildEmailDispatchQueue,
  expandDispatchesForPicker,
  listEmailDispatches,
  type DispatchKind,
} from '@/lib/mail/dispatch'
import { isMailConfigured, sendDayEmailDispatches } from '@/lib/mail/send'
import type { PdfDocType } from '@/lib/pdf/archive'
import { persistClosingPdfs } from '@/lib/pdf/persist'
import { createClient } from '@/lib/supabase/server'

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

export async function finalizeClosing(
  yard: string,
  date: string,
): Promise<
  ActionResult & {
    next?: string
    dispatches?: ClosingDispatchItem[]
    mailNote?: string
    showMailPicker?: boolean
  }
> {
  const session = await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  await supabase.rpc('sync_auto_fuel_variance', { p_yard: yard, p_date: date })
  const { data, error } = await supabase.rpc('finalize_closing', { p_yard: yard, p_date: date })
  if (error) return dbError(error)

  const persist = await persistClosingPdfs(yard, date, session.user.id)
  const wrotePdf =
    persist.internal || persist.customers > 0 || persist.fuel || persist.transfer
  if (persist.errors.length && !wrotePdf) {
    console.error('[closing] pdf persist failed', yard, date, persist)
    // Do NOT revalidatePath here — it remounts the closing page and kills the mail picker dialog.
    return {
      ok: `已埋數，但 PDF 封存失敗（${persist.errors[0]}）。請去文件庫重新封存。`,
      next: String(data),
      dispatches: [],
      showMailPicker: true,
      mailNote: `PDF 封存失敗：${persist.errors[0]}。暫時冇附件可寄。`,
    }
  }
  if (persist.errors.length) {
    console.error('[closing] pdf persist partial', yard, date, persist)
  }

  const prepared = await prepareClosingEmailQueue(yard, date, session.user.id)
  // Defer revalidatePath until after the client finishes the mail picker (see refreshAfterClosing).
  return {
    ok: prepared.dispatches.length > 0 ? '已埋數，請勾選要寄嘅電郵' : '已埋數',
    next: String(data),
    dispatches: prepared.dispatches,
    mailNote: prepared.mailNote,
    showMailPicker: true,
  }
}

/** Call after mail picker finishes so UI refresh does not dismiss the dialog mid-step. */
export async function refreshAfterClosing(yard: string): Promise<void> {
  await requireUser()
  refresh(yard)
}

/** Build pending queue after close; reset previously-sent rows so picker can show them again. */
async function prepareClosingEmailQueue(yard: string, date: string, actingUserId: string) {
  if (!(await isMailConfigured(actingUserId))) {
    return {
      dispatches: [] as ClosingDispatchItem[],
      mailNote: '未設定寄件 App Password／Gmail，略過寄件。可稍後喺用戶管理設定後去文件庫寄。',
    }
  }

  try {
    const queue = await buildEmailDispatchQueue(yard, date, { resetSent: true })
    if (queue.planned === 0) {
      return {
        dispatches: [] as ClosingDispatchItem[],
        mailNote: '冇可寄電郵（未有收件人或未開客戶／DCS 電郵設定）。',
      }
    }
    const rows = await listEmailDispatches(yard, date)
    const pending = rows.filter((r) => r.status === 'pending' || r.status === 'failed')
    const customerIds = [
      ...new Set(pending.map((r) => r.customer_id).filter((id): id is string => Boolean(id))),
    ]
    const pdfIds = [...new Set(pending.flatMap((r) => r.pdf_ids))]
    const nameById = new Map<string, string>()
    const archivesById = new Map<string, { id: string; doc_type: PdfDocType }>()
    const supabase = await createClient()
    if (customerIds.length) {
      const { data: customers } = await supabase
        .from('customers')
        .select('id, name, short_code')
        .in('id', customerIds)
        .returns<{ id: string; name: string; short_code: string | null }[]>()
      for (const c of customers ?? []) {
        const tag = (c.short_code ?? '').trim() || c.name
        nameById.set(c.id, tag)
      }
    }
    if (pdfIds.length) {
      // Prefer user-scoped read; fall back to admin so picker can still split bundles.
      const { data: pdfs, error: pdfErr } = await supabase
        .from('pdf_documents')
        .select('id, doc_type')
        .in('id', pdfIds)
        .returns<{ id: string; doc_type: PdfDocType }[]>()
      if (pdfErr) console.error('[closing] pdf meta lookup failed', pdfErr.message)
      for (const pdf of pdfs ?? []) archivesById.set(pdf.id, pdf)
      if (archivesById.size < pdfIds.length) {
        const { createAdminClient } = await import('@/lib/supabase/admin')
        const admin = createAdminClient()
        const missing = pdfIds.filter((id) => !archivesById.has(id))
        const { data: adminPdfs } = await admin
          .from('pdf_documents')
          .select('id, doc_type')
          .in('id', missing)
          .returns<{ id: string; doc_type: PdfDocType }[]>()
        for (const pdf of adminPdfs ?? []) archivesById.set(pdf.id, pdf)
      }
    }

    const dispatches = expandDispatchesForPicker(pending, archivesById, nameById)
    if (dispatches.length === 0) {
      return {
        dispatches,
        mailNote: '寄件清單建立後仍然冇待寄項目。',
      }
    }
    const mailNote = queue.legacyBundle
      ? '資料庫尚未套用 migration 068：清單已分開勾選，但請儘快喺 Supabase 執行 068_email_dispatches_per_customer.sql。'
      : undefined
    return { dispatches, mailNote }
  } catch (err) {
    const message = err instanceof Error ? err.message : '建立寄件清單失敗'
    console.error('[closing] email queue failed', yard, date, message)
    return {
      dispatches: [] as ClosingDispatchItem[],
      mailNote: `寄件清單建立失敗：${message}`,
    }
  }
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

export async function reopenDay(yard: string, date: string): Promise<ActionResult> {
  await requireUser()
  if (!ISO_DATE_RE.test(date)) return { error: '日期格式唔啱。' }
  const supabase = await createClient()
  const { error } = await supabase.rpc('reopen_day', { p_yard: yard, p_date: date })
  if (error) return dbError(error)
  refresh(yard)
  return { ok: '已重開' }
}
