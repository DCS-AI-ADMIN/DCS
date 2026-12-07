import 'server-only'
import { assertFridgeSheetCompleteForEmail } from '@/lib/fridge-fill-estimated'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { listPdfArchives } from '@/lib/pdf/archive'
import { EMAIL_RE } from '@/lib/username'

export type DispatchKind =
  | 'internal_bundle' // legacy
  | 'internal_fridge'
  | 'fuel'
  | 'customer_sheet'
  | 'customer_transfer'

export type DispatchStatus = 'pending' | 'sent' | 'failed'

export type EmailDispatch = {
  id: string
  kind: DispatchKind
  recipient: string
  pdf_ids: string[]
  status: DispatchStatus
  error: string | null
  sent_at: string | null
  customer_id: string | null
}

export const DISPATCH_KIND_LABEL: Record<DispatchKind, string> = {
  internal_bundle: '雪櫃表＋油表',
  internal_fridge: '雪櫃表',
  fuel: '油表',
  customer_sheet: '客戶雪櫃表',
  customer_transfer: '過貨資料',
}

function normalizeRecipient(raw: string) {
  return raw.normalize('NFKC').replace(/\s/g, '').toLowerCase()
}

function validEmails(list: string[] | null | undefined) {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of list ?? []) {
    const email = normalizeRecipient(String(raw ?? ''))
    if (!email || !EMAIL_RE.test(email) || seen.has(email)) continue
    seen.add(email)
    out.push(email)
  }
  return out
}

function dispatchKey(kind: DispatchKind, recipient: string, customerId: string | null) {
  return `${kind}::${recipient}::${customerId ?? ''}`
}

export async function listEmailDispatches(yard: string, date: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('email_dispatches')
    .select('id, kind, recipient, pdf_ids, status, error, sent_at, customer_id')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .order('kind')
    .order('recipient')
    .returns<EmailDispatch[]>()
  if (error) {
    console.error('[mail.dispatch] list failed', yard, date, error.message)
    return [] as EmailDispatch[]
  }
  return data ?? []
}

/**
 * Build / refresh pending email_dispatches for a closed day from archived PDFs.
 * Leaves already-sent rows alone unless resetSent; refreshes pending/failed with current pdf_ids.
 * Customer sheets/transfers stay one row per customer (not merged by shared email).
 * Yard fridge and fuel are separate rows.
 */
export async function buildEmailDispatchQueue(
  yard: string,
  date: string,
  opts?: { resetSent?: boolean },
) {
  const supabase = await createClient()
  const { data: sheet, error: sheetError } = await supabase
    .from('daily_sheets')
    .select('status')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .maybeSingle<{ status: 'open' | 'closed' }>()
  if (sheetError) throw sheetError
  if (!sheet) throw new Error('搵唔到當日雪櫃表')
  if (sheet.status !== 'closed') throw new Error('未埋數唔可以建立寄件清單')

  const complete = await assertFridgeSheetCompleteForEmail(yard, date)
  if (!complete.ok) throw new Error(complete.error)
  const resetSent = Boolean(opts?.resetSent)

  const archives = await listPdfArchives(yard, date)
  if (archives.length === 0) throw new Error('未有封存 PDF，請先封存')

  const fuel = archives.find((a) => a.doc_type === 'fuel' && !a.customer_id)
  const internal = archives.find((a) => a.doc_type === 'internal_fridge' && !a.customer_id)
  const customerArchives = archives.filter((a) => a.doc_type === 'customer_fridge' && a.customer_id)
  const transferArchives = archives.filter((a) => a.doc_type === 'cargo_transfer' && a.customer_id)
  const customerIds = [
    ...new Set([
      ...customerArchives.map((a) => a.customer_id!),
      ...transferArchives.map((a) => a.customer_id!),
    ]),
  ]

  const [{ data: yardRow }, { data: customers }, { data: companyCustomers }] = await Promise.all([
    supabase.from('yards').select('email').eq('code', yard).maybeSingle<{ email: string }>(),
    customerIds.length
      ? supabase
          .from('customers')
          .select('id, name, short_code, emails, print_customer_sheet, print_transfer_sheet')
          .in('id', customerIds)
          .returns<
            {
              id: string
              name: string
              short_code: string | null
              emails: string[]
              print_customer_sheet: boolean
              print_transfer_sheet: boolean
            }[]
          >()
      : Promise.resolve({
          data: [] as {
            id: string
            name: string
            short_code: string | null
            emails: string[]
            print_customer_sheet: boolean
            print_transfer_sheet: boolean
          }[],
        }),
    supabase
      .from('customers')
      .select('id, name, short_code, emails')
      .eq('short_code', 'DCS')
      .eq('is_active', true)
      .returns<{ id: string; name: string; short_code: string | null; emails: string[] }[]>(),
  ])

  type Planned = {
    kind: DispatchKind
    recipient: string
    pdf_ids: string[]
    customer_id: string | null
  }
  const planned: Planned[] = []

  function isCompanyCustomer(c: { short_code?: string | null; name?: string | null }) {
    return (c.short_code ?? '').trim().toUpperCase() === 'DCS' || c.name === '公司'
  }

  const companyRecipients = new Set<string>([
    ...validEmails(yardRow?.email ? [yardRow.email] : []),
    ...(companyCustomers ?? []).flatMap((c) => validEmails(c.emails)),
  ])

  // 雪櫃表、油表分開排隊，方便只重寄其中一份
  if (internal) {
    for (const email of companyRecipients) {
      planned.push({
        kind: 'internal_fridge',
        recipient: email,
        pdf_ids: [internal.id],
        customer_id: null,
      })
    }
  }
  if (fuel) {
    for (const email of companyRecipients) {
      planned.push({
        kind: 'fuel',
        recipient: email,
        pdf_ids: [fuel.id],
        customer_id: null,
      })
    }
  }

  const customerById = new Map((customers ?? []).map((c) => [c.id, c]))
  for (const archive of customerArchives) {
    const customer = customerById.get(archive.customer_id!)
    if (!customer?.print_customer_sheet) continue
    if (isCompanyCustomer(customer)) continue
    for (const email of validEmails(customer.emails)) {
      planned.push({
        kind: 'customer_sheet',
        recipient: email,
        pdf_ids: [archive.id],
        customer_id: customer.id,
      })
    }
  }

  for (const archive of transferArchives) {
    const customer = customerById.get(archive.customer_id!)
    if (!customer?.print_transfer_sheet) continue
    for (const email of validEmails(customer.emails)) {
      planned.push({
        kind: 'customer_transfer',
        recipient: email,
        pdf_ids: [archive.id],
        customer_id: customer.id,
      })
    }
  }

  if (planned.length === 0) {
    return { created: 0, refreshed: 0, skippedSent: 0, planned: 0 }
  }

  // Deduplicate identical planned rows only (same kind+recipient+customer)
  const deduped = new Map<string, Planned>()
  for (const row of planned) {
    deduped.set(dispatchKey(row.kind, row.recipient, row.customer_id), row)
  }
  const mergedPlanned = [...deduped.values()]

  const existing = await listEmailDispatches(yard, date)
  const byKey = new Map(
    existing.map((row) => [dispatchKey(row.kind, row.recipient, row.customer_id ?? null), row]),
  )

  const admin = createAdminClient()

  // Always drop legacy combined packs — replaced by separate internal_fridge / fuel rows
  await admin
    .from('email_dispatches')
    .delete()
    .eq('yard_code', yard)
    .eq('business_date', date)
    .eq('kind', 'internal_bundle')

  let created = 0
  let refreshed = 0
  let skippedSent = 0

  for (const row of mergedPlanned) {
    const key = dispatchKey(row.kind, row.recipient, row.customer_id)
    const prev = byKey.get(key)
    if (prev?.status === 'sent' && !resetSent) {
      skippedSent += 1
      continue
    }

    if (prev) {
      const { error } = await admin
        .from('email_dispatches')
        .update({
          pdf_ids: row.pdf_ids,
          customer_id: row.customer_id,
          status: 'pending',
          error: null,
          provider_id: null,
          sent_at: null,
        })
        .eq('id', prev.id)
      if (error) throw error
      refreshed += 1
      continue
    }

    const { error } = await admin.from('email_dispatches').insert({
      yard_code: yard,
      business_date: date,
      kind: row.kind,
      recipient: row.recipient,
      pdf_ids: row.pdf_ids,
      customer_id: row.customer_id,
      status: 'pending',
    })
    if (error) throw error
    created += 1
  }

  return { created, refreshed, skippedSent, planned: mergedPlanned.length }
}
