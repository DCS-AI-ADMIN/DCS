import 'server-only'
import nodemailer from 'nodemailer'
import { createAdminClient } from '@/lib/supabase/admin'
import { assertFridgeSheetCompleteForEmail } from '@/lib/fridge-fill-estimated'
import { downloadPdfArchive, type PdfArchiveMeta } from '@/lib/pdf/archive'
import { listEmailDispatches, type EmailDispatch } from '@/lib/mail/dispatch'
import { DISPATCH_KIND_LABEL, parseDispatchPickerId } from '@/lib/mail/dispatch-shared'
import {
  isEnvMailConfigured,
  resolveLoginEmail,
  resolveMailSender,
  type MailSender,
} from '@/lib/mail/credentials'
import { asOfHint, hkNowAsOf } from '@/lib/customer-sheet-asof'
import { rebuildOpenCustomerSheets } from '@/lib/customer-sheet-interim'
import { fmtDate } from '@/lib/dates'
import { yardContactEmail } from '@/lib/emails'
import { renderCustomerSheetPdf } from '@/lib/pdf/render'
import { EMAIL_RE, normalizeEmail } from '@/lib/username'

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

const COMPANY_PACK_KINDS = new Set<EmailDispatch['kind']>([
  'internal_fridge',
  'fuel',
  'internal_bundle',
])

type SendUnit = {
  rows: EmailDispatch[]
  recipient: string
  label: string
  pdfIds: string[]
}

/** Same recipient 雪櫃表＋油表 → one email with both PDFs; otherwise one row = one email. */
function buildSendUnits(rows: EmailDispatch[]): SendUnit[] {
  const packs: EmailDispatch[] = []
  const others: EmailDispatch[] = []
  for (const row of rows) {
    if (COMPANY_PACK_KINDS.has(row.kind)) packs.push(row)
    else others.push(row)
  }

  const units: SendUnit[] = []
  const byRecipient = new Map<string, EmailDispatch[]>()
  for (const row of packs) {
    const list = byRecipient.get(row.recipient) ?? []
    list.push(row)
    byRecipient.set(row.recipient, list)
  }

  for (const [recipient, group] of byRecipient) {
    const kinds = new Set(group.map((r) => r.kind))
    const hasFridge = kinds.has('internal_fridge') || kinds.has('internal_bundle')
    const hasFuel = kinds.has('fuel') || kinds.has('internal_bundle')
    let label: string
    if (hasFridge && hasFuel) label = DISPATCH_KIND_LABEL.internal_bundle
    else if (hasFuel) label = DISPATCH_KIND_LABEL.fuel
    else label = DISPATCH_KIND_LABEL.internal_fridge

    units.push({
      rows: group,
      recipient,
      label,
      pdfIds: [...new Set(group.flatMap((r) => r.pdf_ids))],
    })
  }

  for (const row of others) {
    units.push({
      rows: [row],
      recipient: row.recipient,
      label: DISPATCH_KIND_LABEL[row.kind] ?? row.kind,
      pdfIds: row.pdf_ids,
    })
  }

  return units
}

async function loadArchivesById(ids: string[]) {
  if (ids.length === 0) return new Map<string, PdfArchiveMeta>()
  const supabase = createAdminClient()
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

async function sendOneUnit(
  yard: string,
  date: string,
  unit: SendUnit,
  yardEmail: string | null,
  archives: Map<string, PdfArchiveMeta>,
  sender: MailSender,
  loginCc: string | null,
) {
  const attachments: { filename: string; content: Buffer }[] = []
  for (const pdfId of unit.pdfIds) {
    const meta = archives.get(pdfId)
    if (!meta) throw new Error(`搵唔到 PDF ${pdfId}`)
    const { buffer, displayName } = await downloadPdfArchive(meta)
    attachments.push({
      filename: displayName.endsWith('.pdf') ? displayName : `${displayName}.pdf`,
      content: buffer,
    })
  }
  if (attachments.length === 0) throw new Error('冇附件可以寄')

  const replyTo = yardEmail?.trim() || defaultReplyTo()
  const subject = `【港龍貨櫃】${yard} 場 ${fmtDate(date)} ${unit.label}`
  const html = `<p>${yard} 場 ${fmtDate(date)} ${unit.label}，請查收附件。</p>
<p>如有查詢，請回覆此電郵或聯絡 <a href="mailto:${replyTo}">${replyTo}</a>。</p>`

  return sendGmailEmail(sender, {
    to: unit.recipient,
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

  const supabase = createAdminClient()
  const [{ data: sheet }, { data: yardRow }] = await Promise.all([
    supabase
      .from('daily_sheets')
      .select('status')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .maybeSingle<{ status: 'open' | 'closed' }>(),
    supabase
      .from('yards')
      .select('email, custom_fields')
      .eq('code', yard)
      .maybeSingle<{ email: string | null; custom_fields: unknown }>(),
  ])

  if (!sheet) throw new Error('搵唔到當日雪櫃表')
  if (sheet.status !== 'closed') throw new Error('未埋數唔可以寄信')

  const complete = await assertFridgeSheetCompleteForEmail(yard, date)
  if (!complete.ok) throw new Error(complete.error)

  const allRows = (await listEmailDispatches(yard, date)).filter((r) => r.kind !== 'customer_sheet_interim')
  const pendingRows = allRows.filter((r) => r.status === 'pending' || r.status === 'failed')
  // A picker can resend a row that was already sent. Bulk send still skips those.
  const selectable = opts?.onlyIds?.length
    ? allRows.filter((r) => r.status === 'pending' || r.status === 'failed' || r.status === 'sent')
    : pendingRows
  const rowById = new Map(selectable.map((r) => [r.id, r]))

  // Resolve picker ids (including legacy bundle parts like `${id}::fuel`)
  type Part = 'internal_fridge' | 'fuel'
  const selected = new Map<string, { row: EmailDispatch; parts: Set<Part> | 'all' }>()
  if (opts?.onlyIds?.length) {
    for (const raw of opts.onlyIds) {
      const { dispatchId, part } = parseDispatchPickerId(raw)
      const row = rowById.get(dispatchId)
      if (!row) continue
      if (!part) {
        selected.set(dispatchId, { row, parts: 'all' })
        continue
      }
      const prev = selected.get(dispatchId)
      if (prev?.parts === 'all') continue
      const parts = prev?.parts instanceof Set ? prev.parts : new Set<Part>()
      parts.add(part)
      selected.set(dispatchId, { row, parts })
    }
  } else {
    for (const row of pendingRows) selected.set(row.id, { row, parts: 'all' })
  }

  if (selected.size === 0) {
    return { sent: 0, failed: 0, skipped: 0, configured: true, senderSource: sender.source }
  }

  // Need archive types before filtering legacy bundle parts
  const previewPdfIds = [...new Set([...selected.values()].flatMap((s) => s.row.pdf_ids))]
  const archives = await loadArchivesById(previewPdfIds)

  const workingRows: EmailDispatch[] = []
  /** For legacy bundles: original pdf set so we can leave unselected parts pending. */
  const bundleRemainders = new Map<string, string[]>()

  for (const { row, parts } of selected.values()) {
    if (row.kind !== 'internal_bundle' || parts === 'all') {
      workingRows.push(row)
      continue
    }

    const chosen = row.pdf_ids.filter((pdfId) => {
      const meta = archives.get(pdfId)
      if (!meta) return false
      if (parts.has('internal_fridge') && meta.doc_type === 'internal_fridge') return true
      if (parts.has('fuel') && meta.doc_type === 'fuel') return true
      return false
    })
    const remainder = row.pdf_ids.filter((id) => !chosen.includes(id))
    if (remainder.length) bundleRemainders.set(row.id, remainder)

    const kind: EmailDispatch['kind'] =
      parts.has('internal_fridge') && parts.has('fuel')
        ? 'internal_bundle'
        : parts.has('fuel')
          ? 'fuel'
          : 'internal_fridge'

    workingRows.push({ ...row, kind, pdf_ids: chosen })
  }

  if (workingRows.length === 0) {
    return { sent: 0, failed: 0, skipped: 0, configured: true, senderSource: sender.source }
  }

  const units = buildSendUnits(workingRows)
  const admin = createAdminClient()

  let sent = 0
  let failed = 0

  for (const unit of units) {
    const rowIds = unit.rows.map((r) => r.id)
    try {
      const providerId = await sendOneUnit(
        yard,
        date,
        unit,
        yardContactEmail(yardRow?.custom_fields, yardRow?.email) || null,
        archives,
        sender,
        loginCc,
      )
      for (const id of rowIds) {
        const remainder = bundleRemainders.get(id)
        if (remainder?.length) {
          const { error } = await admin
            .from('email_dispatches')
            .update({
              pdf_ids: remainder,
              status: 'pending',
              provider_id: providerId,
              error: null,
              sent_at: null,
            })
            .eq('id', id)
          if (error) throw error
        } else {
          const { error } = await admin
            .from('email_dispatches')
            .update({
              status: 'sent',
              provider_id: providerId,
              error: null,
              sent_at: new Date().toISOString(),
            })
            .eq('id', id)
          if (error) throw error
        }
      }
      sent += 1
    } catch (err) {
      const message = err instanceof Error ? err.message : '寄信失敗'
      console.error('[mail.send] dispatch failed', rowIds.join(','), message)
      await admin
        .from('email_dispatches')
        .update({
          status: 'failed',
          error: message.slice(0, 500),
          provider_id: null,
          sent_at: null,
        })
        .in('id', rowIds)
      failed += 1
    }
  }

  return { sent, failed, skipped: 0, configured: true, senderSource: sender.source }
}

function validCustomerEmails(list: string[] | null | undefined) {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of list ?? []) {
    const email = normalizeEmail(String(raw ?? ''))
    if (!email || !EMAIL_RE.test(email) || seen.has(email)) continue
    seen.add(email)
    out.push(email)
  }
  return out
}

async function upsertInterimDispatch(
  yard: string,
  date: string,
  customerId: string,
  recipient: string,
  patch: { status: 'pending' | 'sent' | 'failed'; error?: string | null; providerId?: string | null },
) {
  const admin = createAdminClient()
  const { data: existing } = await admin
    .from('email_dispatches')
    .select('id')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .eq('kind', 'customer_sheet_interim')
    .eq('recipient', recipient)
    .eq('customer_id', customerId)
    .maybeSingle<{ id: string }>()

  const row = {
    yard_code: yard,
    business_date: date,
    kind: 'customer_sheet_interim',
    recipient,
    customer_id: customerId,
    pdf_ids: [] as string[],
    status: patch.status,
    error: patch.error ?? null,
    provider_id: patch.providerId ?? null,
    sent_at: patch.status === 'sent' ? new Date().toISOString() : null,
  }

  if (existing?.id) {
    const { error } = await admin.from('email_dispatches').update(row).eq('id', existing.id)
    if (error) throw error
    return
  }
  const { error } = await admin.from('email_dispatches').insert(row)
  if (error) throw error
}

/** Live interim customer sheet mail. Does not close the day or use archived PDFs. */
export async function sendInterimCustomerSheetEmails(
  yard: string,
  date: string,
  customerId: string,
  actingUserId?: string | null,
): Promise<SendSummary & { asOf: string; recipients: number }> {
  const asOf = hkNowAsOf()
  const sender = await resolveMailSender(actingUserId)
  if (!sender) {
    return { sent: 0, failed: 0, skipped: 0, configured: false, asOf, recipients: 0 }
  }
  const loginCc = await resolveLoginEmail(actingUserId)
  const supabase = createAdminClient()
  const [{ data: sheet }, { data: yardRow }, { data: customer }, { data: logs }] = await Promise.all([
    supabase
      .from('daily_sheets')
      .select('status')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .maybeSingle<{ status: 'open' | 'closed' }>(),
    supabase
      .from('yards')
      .select('email, custom_fields')
      .eq('code', yard)
      .maybeSingle<{ email: string | null; custom_fields: unknown }>(),
    supabase
      .from('customers')
      .select('id, name, emails, print_customer_sheet')
      .eq('id', customerId)
      .maybeSingle<{ id: string; name: string; emails: string[] | null; print_customer_sheet: boolean }>(),
    supabase
      .from('internal_fridge_logs')
      .select('id')
      .eq('yard_code', yard)
      .eq('customer_id', customerId)
      .lte('entry_date', date)
      .or(`exit_date.is.null,exit_date.gte.${date}`)
      .limit(1),
  ])

  if (!sheet) throw new Error('搵唔到當日雪櫃表')
  if (sheet.status !== 'open') throw new Error('已埋數請用正式客戶雪櫃表寄信')
  if (!customer) throw new Error('搵唔到客戶')
  if (!logs?.length) throw new Error('呢個客戶當日冇在場雪櫃')

  const recipients = validCustomerEmails(customer.emails)
  if (recipients.length === 0) throw new Error('呢個客戶未有有效電郵')

  await rebuildOpenCustomerSheets(yard, date)
  const rendered = await renderCustomerSheetPdf(yard, date, customerId, { asOf })
  if (!rendered) throw new Error('未能產生中途客戶雪櫃表')

  const replyTo = yardContactEmail(yardRow?.custom_fields, yardRow?.email) || defaultReplyTo()
  const hint = asOfHint(asOf)
  const label = `中途客戶雪櫃表 · ${customer.name} · ${hint}`
  const subject = `【港龍貨櫃】${yard} 場 ${fmtDate(date)} ${label}`
  const html = `<p>${yard} 場 ${fmtDate(date)} ${customer.name} 客戶雪櫃表（${hint}），請查收附件。</p>
<p>如有查詢，請回覆此電郵或聯絡 <a href="mailto:${replyTo}">${replyTo}</a>。</p>`

  let sent = 0
  let failed = 0
  for (const recipient of recipients) {
    try {
      const providerId = await sendGmailEmail(sender, {
        to: recipient,
        cc: loginCc,
        subject,
        replyTo,
        html,
        attachments: [
          {
            filename: rendered.displayName.endsWith('.pdf') ? rendered.displayName : `${rendered.displayName}.pdf`,
            content: rendered.buffer,
          },
        ],
      })
      await upsertInterimDispatch(yard, date, customerId, recipient, {
        status: 'sent',
        providerId,
      })
      sent += 1
    } catch (err) {
      const message = err instanceof Error ? err.message : '寄信失敗'
      console.error('[mail.send] interim dispatch failed', yard, date, customerId, recipient, message)
      try {
        await upsertInterimDispatch(yard, date, customerId, recipient, {
          status: 'failed',
          error: message.slice(0, 500),
        })
      } catch (recordErr) {
        console.error('[mail.send] interim dispatch record failed', recordErr)
      }
      failed += 1
    }
  }

  return { sent, failed, skipped: 0, configured: true, senderSource: sender.source, asOf, recipients: recipients.length }
}

/** True when env fallback exists, or when a specific user has SMTP configured. */
export async function isMailConfigured(actingUserId?: string | null) {
  if (actingUserId) {
    const sender = await resolveMailSender(actingUserId)
    return Boolean(sender)
  }
  return isEnvMailConfigured()
}
