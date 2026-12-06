import 'server-only'
import nodemailer from 'nodemailer'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { assertFridgeSheetCompleteForEmail } from '@/lib/fridge-fill-estimated'
import { downloadPdfArchive, type PdfArchiveMeta } from '@/lib/pdf/archive'
import { listEmailDispatches, type EmailDispatch } from '@/lib/mail/dispatch'
import { fmtDate } from '@/lib/dates'

type SendSummary = {
  sent: number
  failed: number
  skipped: number
  configured: boolean
}

function gmailUser() {
  return process.env.GMAIL_USER?.trim() || ''
}

function gmailAppPassword() {
  return process.env.GMAIL_APP_PASSWORD?.trim() || ''
}

function mailConfigured() {
  return Boolean(gmailUser() && gmailAppPassword())
}

function mailFrom() {
  const user = gmailUser()
  const configured = process.env.MAIL_FROM?.trim()
  if (configured) return configured
  return user ? `DCS <${user}>` : 'DCS <dcs.k.lui@gmail.com>'
}

function defaultReplyTo() {
  return process.env.MAIL_REPLY_TO?.trim() || 'k@dragoncontainer.com.hk'
}

function kindLabel(kind: EmailDispatch['kind']) {
  if (kind === 'internal_bundle') return '雪櫃表＋油表'
  if (kind === 'customer_transfer') return '過貨資料'
  return '客戶雪櫃表'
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

async function sendGmailEmail(input: {
  to: string
  subject: string
  replyTo?: string | null
  html: string
  attachments: { filename: string; content: Buffer }[]
}) {
  const user = gmailUser()
  const pass = gmailAppPassword()
  if (!user || !pass) throw new Error('未設定 GMAIL_USER / GMAIL_APP_PASSWORD')

  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  })

  const replyTo = input.replyTo?.trim() || defaultReplyTo()
  const info = await transporter.sendMail({
    from: mailFrom(),
    to: input.to,
    bcc: user,
    replyTo,
    subject: input.subject,
    html: input.html,
    attachments: input.attachments.map((a) => ({
      filename: a.filename,
      content: a.content,
      contentType: 'application/pdf',
    })),
  })

  return typeof info.messageId === 'string' ? info.messageId : null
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
    attachments.push({
      filename: displayName.endsWith('.pdf') ? displayName : `${displayName}.pdf`,
      content: buffer,
    })
  }
  if (attachments.length === 0) throw new Error('冇附件可以寄')

  const label = kindLabel(row.kind)
  const replyTo = yardEmail?.trim() || defaultReplyTo()
  const subject = `【港龍貨櫃】${yard} 場 ${fmtDate(date)} ${label}`
  const html = `<p>${yard} 場 ${fmtDate(date)} ${label}，請查收附件。</p>
<p>如有查詢，請回覆此電郵或聯絡 <a href="mailto:${replyTo}">${replyTo}</a>。</p>`

  return sendGmailEmail({
    to: row.recipient,
    subject,
    replyTo,
    html,
    attachments,
  })
}

/**
 * Send pending/failed email_dispatches for a closed day via Gmail SMTP.
 * No-op with clear error when Gmail credentials are missing.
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

  const complete = await assertFridgeSheetCompleteForEmail(yard, date)
  if (!complete.ok) throw new Error(complete.error)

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
