import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { listPdfArchives } from '@/lib/pdf/archive'
import { EMAIL_RE } from '@/lib/username'

export type DispatchKind = 'internal_bundle' | 'customer_sheet' | 'customer_transfer'
export type DispatchStatus = 'pending' | 'sent' | 'failed'

export type EmailDispatch = {
  id: string
  kind: DispatchKind
  recipient: string
  pdf_ids: string[]
  status: DispatchStatus
  error: string | null
  sent_at: string | null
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

export async function listEmailDispatches(yard: string, date: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('email_dispatches')
    .select('id, kind, recipient, pdf_ids, status, error, sent_at')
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
 * Leaves already-sent rows alone; refreshes pending/failed with current pdf_ids.
 */
export async function buildEmailDispatchQueue(yard: string, date: string) {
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

  const archives = await listPdfArchives(yard, date)
  if (archives.length === 0) throw new Error('未有封存 PDF，請先封存')

  const internal = archives.find((a) => a.doc_type === 'internal_fridge' && !a.customer_id)
  const customerArchives = archives.filter((a) => a.doc_type === 'customer_fridge' && a.customer_id)
  const transferArchives = archives.filter((a) => a.doc_type === 'cargo_transfer' && a.customer_id)
  const customerIds = [
    ...new Set([
      ...customerArchives.map((a) => a.customer_id!),
      ...transferArchives.map((a) => a.customer_id!),
    ]),
  ]

  const [{ data: yardRow }, { data: customers }] = await Promise.all([
    supabase.from('yards').select('email').eq('code', yard).maybeSingle<{ email: string }>(),
    customerIds.length
      ? supabase
          .from('customers')
          .select('id, emails, print_customer_sheet, print_transfer_sheet')
          .in('id', customerIds)
          .returns<
            {
              id: string
              emails: string[]
              print_customer_sheet: boolean
              print_transfer_sheet: boolean
            }[]
          >()
      : Promise.resolve({
          data: [] as {
            id: string
            emails: string[]
            print_customer_sheet: boolean
            print_transfer_sheet: boolean
          }[],
        }),
  ])

  type Planned = { kind: DispatchKind; recipient: string; pdf_ids: string[] }
  const planned: Planned[] = []

  for (const email of validEmails(yardRow?.email ? [yardRow.email] : [])) {
    if (internal) planned.push({ kind: 'internal_bundle', recipient: email, pdf_ids: [internal.id] })
  }

  const customerById = new Map((customers ?? []).map((c) => [c.id, c]))
  for (const archive of customerArchives) {
    const customer = customerById.get(archive.customer_id!)
    if (!customer?.print_customer_sheet) continue
    for (const email of validEmails(customer.emails)) {
      planned.push({ kind: 'customer_sheet', recipient: email, pdf_ids: [archive.id] })
    }
  }

  for (const archive of transferArchives) {
    const customer = customerById.get(archive.customer_id!)
    // Opt-in: only queue when 過貨可電郵 PDF is on (optional email)
    if (!customer?.print_transfer_sheet) continue
    for (const email of validEmails(customer.emails)) {
      planned.push({ kind: 'customer_transfer', recipient: email, pdf_ids: [archive.id] })
    }
  }

  if (planned.length === 0) {
    return { created: 0, refreshed: 0, skippedSent: 0, planned: 0 }
  }

  // Merge same kind+recipient (e.g. shared email across customers) into one dispatch with multiple PDFs
  const merged = new Map<string, Planned>()
  for (const row of planned) {
    const key = `${row.kind}::${row.recipient}`
    const prev = merged.get(key)
    if (prev) {
      const ids = new Set([...prev.pdf_ids, ...row.pdf_ids])
      merged.set(key, { ...prev, pdf_ids: [...ids] })
    } else {
      merged.set(key, row)
    }
  }
  const mergedPlanned = [...merged.values()]

  const existing = await listEmailDispatches(yard, date)
  const byKey = new Map(existing.map((row) => [`${row.kind}::${row.recipient}`, row]))

  const admin = createAdminClient()
  let created = 0
  let refreshed = 0
  let skippedSent = 0

  for (const row of mergedPlanned) {
    const key = `${row.kind}::${row.recipient}`
    const prev = byKey.get(key)
    if (prev?.status === 'sent') {
      skippedSent += 1
      continue
    }

    if (prev) {
      const { error } = await admin
        .from('email_dispatches')
        .update({
          pdf_ids: row.pdf_ids,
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
      status: 'pending',
    })
    if (error) throw error
    created += 1
  }

  return { created, refreshed, skippedSent, planned: mergedPlanned.length }
}
