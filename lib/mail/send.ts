import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { downloadPdfArchive, type PdfArchiveMeta } from '@/lib/pdf/archive'
import { listEmailDispatches, type EmailDispatch } from '@/lib/mail/dispatch'
import { fmtDate } from '@/lib/dates'

type SendSummary = {
  sent: number
  failed: number
  skipped: number
  configured: boolean
}

function mailConfigured() {
  return Boolean(process.env.RESEND_API_KEY?.trim())
}

function mailFrom() {
  return process.env.MAIL_FROM?.trim() || 'DCS <onboarding@resend.dev>'
}

async function loadArchivesById(ids: string[]) {
  if (ids.length === 0) return new Map<string, PdfArchiveMeta>()
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('pdf_documents')
    .select('id, doc_type, customer_id, storage_path, display_name, revision, generated_at')
    .in('id', ids)
    .returns<PdfArchiveMeta[]>()
  if (error) throw error
  return new Map((data ?? []).map((row) => [row.id, row]))
}

async function sendResendEmail(input: {
  to: string
  subject: string
  replyTo?: string | null
  html: string
  attachments: { filename: string; content: Buffer }[]
}) {
  const apiKey = process.env.RESEND_API_KEY?.trim()
  if (!apiKey) throw new Error('未設定 RESEND_API_KEY')

  const body = {
    from: mailFrom(),
    to: [input.to],
    subject: input.subject,
    html: input.html,
    ...(input.replyTo ? { reply_to: input.replyTo } : {}),
    attachments: input.attachments.map((a) => ({
      filename: a.filename,
      content: a.content.toString('base64'),
    })),
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  const payload = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string }
  if (!res.ok) {
    throw new Error(payload.message || payload.name || `Resend HTTP ${res.status}`)
  }
  return payload.id ?? null
}

async function sendOneDispatch(
  yard: string,
  date: string,
  row: EmailDispatch,
  yardEmail: string | null,
  archives: Map<string, PdfArchiveMeta>,
) {
  const attachments: { filename: string; content: Buffer }[] = []
  for (const pdfId of row.pdf_ids) {
    const meta = archives.get(pdfId)
    if (!meta) throw new Error(`搵唔到 PDF ${pdfId}`)
    const { buffer, displayName } = await downloadPdfArchive(meta)
    attachments.push({ filename: displayName.endsWith('.pdf') ? displayName : `${displayName}.pdf`, content: buffer })
  }
  if (attachments.length === 0) throw new Error('冇附件可以寄')

  const kindLabel = row.kind === 'internal_bundle' ? '內部雪櫃表' : '客戶雪櫃表'
  const subject = `【港龍貨櫃】${yard} 場 ${fmtDate(date)} ${kindLabel}`
  const html = `<p>${yard} 場 ${fmtDate(date)} ${kindLabel}，請查收附件。</p>`

  return sendResendEmail({
    to: row.recipient,
    subject,
    replyTo: yardEmail,
    html,
    attachments,
  })
}

/**
 * Send pending/failed email_dispatches for a closed day via Resend.
 * No-op with clear error when RESEND_API_KEY is missing.
 */
export async function sendDayEmailDispatches(yard: string, date: string): Promise<SendSummary> {
  if (!mailConfigured()) {
    return { sent: 0, failed: 0, skipped: 0, configured: false }
  }

  const supabase = await createClient()
  const [{ data: sheet }, { data: yardRow }] = await Promise.all([
    supabase
      .from('daily_sheets')
      .select('status')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .maybeSingle<{ status: 'open' | 'closed' }>(),
    supabase.from('yards').select('email').eq('code', yard).maybeSingle<{ email: string | null }>(),
  ])

  if (!sheet) throw new Error('搵唔到當日雪櫃表')
  if (sheet.status !== 'closed') throw new Error('未埋數唔可以寄信')

  const rows = (await listEmailDispatches(yard, date)).filter((r) => r.status === 'pending' || r.status === 'failed')
  if (rows.length === 0) return { sent: 0, failed: 0, skipped: 0, configured: true }

  const pdfIds = [...new Set(rows.flatMap((r) => r.pdf_ids))]
  const archives = await loadArchivesById(pdfIds)
  const admin = createAdminClient()

  let sent = 0
  let failed = 0

  for (const row of rows) {
    try {
      const providerId = await sendOneDispatch(yard, date, row, yardRow?.email ?? null, archives)
      const { error } = await admin
        .from('email_dispatches')
        .update({
          status: 'sent',
          provider_id: providerId,
          error: null,
          sent_at: new Date().toISOString(),
        })
        .eq('id', row.id)
      if (error) throw error
      sent += 1
    } catch (err) {
      const message = err instanceof Error ? err.message : '寄信失敗'
      console.error('[mail.send] dispatch failed', row.id, message)
      await admin
        .from('email_dispatches')
        .update({
          status: 'failed',
          error: message.slice(0, 500),
          provider_id: null,
          sent_at: null,
        })
        .eq('id', row.id)
      failed += 1
    }
  }

  return { sent, failed, skipped: 0, configured: true }
}

export function isMailConfigured() {
  return mailConfigured()
}
