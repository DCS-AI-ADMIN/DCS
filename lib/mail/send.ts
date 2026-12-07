import 'server-only'
import nodemailer from 'nodemailer'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { assertFridgeSheetCompleteForEmail } from '@/lib/fridge-fill-estimated'
import { downloadPdfArchive, type PdfArchiveMeta } from '@/lib/pdf/archive'
import { listEmailDispatches, type EmailDispatch } from '@/lib/mail/dispatch'
import {
  isEnvMailConfigured,
  resolveLoginEmail,
  resolveMailSender,
  type MailSender,
} from '@/lib/mail/credentials'
import { fmtDate } from '@/lib/dates'
import { normalizeEmail } from '@/lib/username'

type SendSummary = {
  sent: number
  failed: number
  skipped: number
  configured: boolean
  senderSource?: MailSender['source']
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

async function sendGmailEmail(
  sender: MailSender,
  input: {
    to: string
    cc?: string | null
    subject: string
    replyTo?: string | null
    html: string
    attachments: { filename: string; content: Buffer }[]
  },
) {
  const host = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com'
  const port = Number(process.env.SMTP_PORT?.trim() || '465')
  const secure = process.env.SMTP_SECURE?.trim() !== 'false'
  const transporter = nodemailer.createTransport({
    host,
    port: Number.isFinite(port) ? port : 465,
    secure,
    auth: { user: sender.user, pass: sender.pass },
  })

  const replyTo = input.replyTo?.trim() || defaultReplyTo()
  const toNorm = normalizeEmail(input.to)
  const ccNorm = input.cc ? normalizeEmail(input.cc) : ''
  // CC 登入電郵；若同收件人／寄件 SMTP 帳號則略過，避免重複
  const cc =
    ccNorm && ccNorm !== toNorm && ccNorm !== normalizeEmail(sender.user) ? ccNorm : undefined

  const info = await transporter.sendMail({
    from: sender.from,
    to: input.to,
    ...(cc ? { cc } : {}),
    bcc: sender.user,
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
  sender: MailSender,
  loginCc: string | null,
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

  return sendGmailEmail(sender, {
    to: row.recipient,
    cc: loginCc,
    subject,
    replyTo,
    html,
    attachments,
  })
}

/**
 * Send pending/failed email_dispatches for a closed day via Gmail SMTP.
 * Uses the acting user's stored Gmail App Password when available; else GMAIL_* env.
 */
export async function sendDayEmailDispatches(
  yard: string,
  date: string,
  actingUserId?: string | null,
  opts?: { onlyIds?: string[] },
): Promise<SendSummary> {
  const sender = await resolveMailSender(actingUserId)
  if (!sender) {
    return { sent: 0, failed: 0, skipped: 0, configured: false }
  }
  const loginCc = await resolveLoginEmail(actingUserId)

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

  const onlyIds = opts?.onlyIds ? new Set(opts.onlyIds) : null
  const rows = (await listEmailDispatches(yard, date))
    .filter((r) => r.status === 'pending' || r.status === 'failed')
    .filter((r) => (onlyIds ? onlyIds.has(r.id) : true))
  if (rows.length === 0) return { sent: 0, failed: 0, skipped: 0, configured: true, senderSource: sender.source }

  const pdfIds = [...new Set(rows.flatMap((r) => r.pdf_ids))]
  const archives = await loadArchivesById(pdfIds)
  const admin = createAdminClient()

  let sent = 0
  let failed = 0

  for (const row of rows) {
    try {
      const providerId = await sendOneDispatch(
        yard,
        date,
        row,
        yardRow?.email ?? null,
        archives,
        sender,
        loginCc,
      )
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

  return { sent, failed, skipped: 0, configured: true, senderSource: sender.source }
}

/** True when env fallback exists, or when a specific user has SMTP configured. */
export async function isMailConfigured(actingUserId?: string | null) {
  if (actingUserId) {
    const sender = await resolveMailSender(actingUserId)
    return Boolean(sender)
  }
  return isEnvMailConfigured()
}
