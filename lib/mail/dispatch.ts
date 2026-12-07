import 'server-only'
import { assertFridgeSheetCompleteForEmail } from '@/lib/fridge-fill-estimated'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { listPdfArchives, type PdfArchiveMeta } from '@/lib/pdf/archive'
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

/** Picker id for one half of a legacy internal_bundle row. */
export function bundlePartPickerId(dispatchId: string, part: 'internal_fridge' | 'fuel') {
  return `${dispatchId}::${part}`
}

export function parseDispatchPickerId(raw: string): {
  dispatchId: string
  part: 'internal_fridge' | 'fuel' | null
} {
  const id = String(raw ?? '')
  if (id.endsWith('::internal_fridge')) {
    return { dispatchId: id.slice(0, -'::internal_fridge'.length), part: 'internal_fridge' }
  }
  if (id.endsWith('::fuel')) {
    return { dispatchId: id.slice(0, -'::fuel'.length), part: 'fuel' }
  }
  return { dispatchId: id, part: null }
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

function isMissingCustomerIdColumn(message: string) {
  return /customer_id/i.test(message) && /(column|schema|does not exist|could not find)/i.test(message)
}

function isKindConstraintError(message: string) {
  return (
    /kind/i.test(message) &&
    /(check|constraint|violat|invalid|not-null|enum)/i.test(message)
  ) || /email_dispatches_kind_check/i.test(message)
}

export async function listEmailDispatches(yard: string, date: string) {
  const supabase = await createClient()
  const full = await supabase
    .from('email_dispatches')
    .select('id, kind, recipient, pdf_ids, status, error, sent_at, customer_id')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .order('kind')
    .order('recipient')
    .returns<EmailDispatch[]>()

  if (!full.error) return full.data ?? []

  if (isMissingCustomerIdColumn(full.error.message)) {
    const legacy = await supabase
      .from('email_dispatches')
      .select('id, kind, recipient, pdf_ids, status, error, sent_at')
      .eq('yard_code', yard)
      .eq('business_date', date)
      .order('kind')
      .order('recipient')
      .returns<Omit<EmailDispatch, 'customer_id'>[]>()
    if (legacy.error) {
      console.error('[mail.dispatch] list failed', yard, date, legacy.error.message)
      return [] as EmailDispatch[]
    }
    return (legacy.data ?? []).map((row) => ({ ...row, customer_id: null }))
  }

  console.error('[mail.dispatch] list failed', yard, date, full.error.message)
  return [] as EmailDispatch[]
}

type Planned = {
  kind: DispatchKind
  recipient: string
  pdf_ids: string[]
  customer_id: string | null
}

async function upsertPlannedRows(
  yard: string,
  date: string,
  planned: Planned[],
  existing: EmailDispatch[],
  resetSent: boolean,
  includeCustomerId: boolean,
) {
  const admin = createAdminClient()
  const byKey = new Map(
    existing.map((row) => [dispatchKey(row.kind, row.recipient, row.customer_id ?? null), row]),
  )

  let created = 0
  let refreshed = 0
  let skippedSent = 0

  for (const row of planned) {
    const key = dispatchKey(row.kind, row.recipient, row.customer_id)
    const prev = byKey.get(key)
    if (prev?.status === 'sent' && !resetSent) {
      skippedSent += 1
      continue
    }

    if (prev) {
      const patch: Record<string, unknown> = {
        pdf_ids: row.pdf_ids,
        status: 'pending',
        error: null,
        provider_id: null,
        sent_at: null,
      }
      if (includeCustomerId) patch.customer_id = row.customer_id
      const { error } = await admin.from('email_dispatches').update(patch).eq('id', prev.id)
      if (error) throw error
      refreshed += 1
      continue
    }

    const insertRow: Record<string, unknown> = {
      yard_code: yard,
      business_date: date,
      kind: row.kind,
      recipient: row.recipient,
      pdf_ids: row.pdf_ids,
      status: 'pending',
    }
    if (includeCustomerId) insertRow.customer_id = row.customer_id

    const { error } = await admin.from('email_dispatches').insert(insertRow)
    if (error) throw error
    created += 1
  }

  return { created, refreshed, skippedSent }
}

function toLegacyCompanyBundles(planned: Planned[]): Planned[] {
  const customerRows = planned.filter(
    (row) => row.kind === 'customer_sheet' || row.kind === 'customer_transfer',
  )
  const packs = planned.filter(
    (row) => row.kind === 'internal_fridge' || row.kind === 'fuel' || row.kind === 'internal_bundle',
  )
  const byRecipient = new Map<string, string[]>()
  for (const row of packs) {
    const list = byRecipient.get(row.recipient) ?? []
    for (const id of row.pdf_ids) {
      if (!list.includes(id)) list.push(id)
    }
    byRecipient.set(row.recipient, list)
  }
  const bundles: Planned[] = [...byRecipient.entries()].map(([recipient, pdf_ids]) => ({
    kind: 'internal_bundle',
    recipient,
    pdf_ids,
    customer_id: null,
  }))
  // Old unique key cannot keep per-customer rows with shared email — merge pdfs per kind+recipient
  const mergedCustomers = new Map<string, Planned>()
  for (const row of customerRows) {
    const key = `${row.kind}::${row.recipient}`
    const prev = mergedCustomers.get(key)
    if (!prev) {
      mergedCustomers.set(key, { ...row, customer_id: null, pdf_ids: [...row.pdf_ids] })
      continue
    }
    for (const id of row.pdf_ids) {
      if (!prev.pdf_ids.includes(id)) prev.pdf_ids.push(id)
    }
  }
  return [...bundles, ...mergedCustomers.values()]
}

/**
 * Build / refresh pending email_dispatches for a closed day from archived PDFs.
 * Leaves already-sent rows alone unless resetSent; refreshes pending/failed with current pdf_ids.
 * Customer sheets/transfers stay one row per customer when schema allows.
 * Yard fridge and fuel are separate rows when schema allows; otherwise one legacy bundle.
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

  const planned: Planned[] = []

  function isCompanyCustomer(c: { short_code?: string | null; name?: string | null }) {
    return (c.short_code ?? '').trim().toUpperCase() === 'DCS' || c.name === '公司'
  }

  const companyRecipients = new Set<string>([
    ...validEmails(yardRow?.email ? [yardRow.email] : []),
    ...(companyCustomers ?? []).flatMap((c) => validEmails(c.emails)),
  ])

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
    return { created: 0, refreshed: 0, skippedSent: 0, planned: 0, legacyBundle: false }
  }

  const deduped = new Map<string, Planned>()
  for (const row of planned) {
    deduped.set(dispatchKey(row.kind, row.recipient, row.customer_id), row)
  }
  const mergedPlanned = [...deduped.values()]

  const existing = await listEmailDispatches(yard, date)
  const admin = createAdminClient()

  // Drop legacy combined packs before writing split rows (recreated on schema fallback)
  await admin
    .from('email_dispatches')
    .delete()
    .eq('yard_code', yard)
    .eq('business_date', date)
    .eq('kind', 'internal_bundle')

  try {
    const result = await upsertPlannedRows(
      yard,
      date,
      mergedPlanned,
      existing.filter((row) => row.kind !== 'internal_bundle'),
      resetSent,
      true,
    )
    return { ...result, planned: mergedPlanned.length, legacyBundle: false }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const compat = isKindConstraintError(message) || isMissingCustomerIdColumn(message)
    if (!compat) throw err

    console.warn('[mail.dispatch] schema missing split support; using legacy bundle rows', message)
    const legacyPlanned = toLegacyCompanyBundles(mergedPlanned)
    // Also drop any half-written new-kind rows for this day so picker stays consistent
    await admin
      .from('email_dispatches')
      .delete()
      .eq('yard_code', yard)
      .eq('business_date', date)
      .in('kind', ['internal_fridge', 'fuel'])

    const result = await upsertPlannedRows(
      yard,
      date,
      legacyPlanned,
      (await listEmailDispatches(yard, date)).filter((row) => row.kind !== 'internal_fridge' && row.kind !== 'fuel'),
      resetSent,
      false,
    )
    return { ...result, planned: legacyPlanned.length, legacyBundle: true }
  }
}

/** Turn DB rows into picker rows; legacy 雪櫃表＋油表 becomes two checkboxes. */
export function expandDispatchesForPicker(
  rows: EmailDispatch[],
  archivesById: Map<string, Pick<PdfArchiveMeta, 'id' | 'doc_type'>>,
  customerNameById: Map<string, string>,
): {
  id: string
  kind: DispatchKind
  recipient: string
  pdfCount: number
  label: string
  customerId: string | null
}[] {
  const out: {
    id: string
    kind: DispatchKind
    recipient: string
    pdfCount: number
    label: string
    customerId: string | null
  }[] = []

  for (const row of rows) {
    if (row.kind === 'internal_bundle') {
      const metas = row.pdf_ids
        .map((id) => archivesById.get(id))
        .filter((m): m is Pick<PdfArchiveMeta, 'id' | 'doc_type'> => Boolean(m))
      const fridgeIds = metas.filter((m) => m.doc_type === 'internal_fridge').map((m) => m.id)
      const fuelIds = metas.filter((m) => m.doc_type === 'fuel').map((m) => m.id)

      if (fridgeIds.length) {
        out.push({
          id: bundlePartPickerId(row.id, 'internal_fridge'),
          kind: 'internal_fridge',
          recipient: row.recipient,
          pdfCount: fridgeIds.length,
          label: DISPATCH_KIND_LABEL.internal_fridge,
          customerId: null,
        })
      }
      if (fuelIds.length) {
        out.push({
          id: bundlePartPickerId(row.id, 'fuel'),
          kind: 'fuel',
          recipient: row.recipient,
          pdfCount: fuelIds.length,
          label: DISPATCH_KIND_LABEL.fuel,
          customerId: null,
        })
      }
      if (!fridgeIds.length && !fuelIds.length) {
        out.push({
          id: row.id,
          kind: row.kind,
          recipient: row.recipient,
          pdfCount: row.pdf_ids.length,
          label: DISPATCH_KIND_LABEL.internal_bundle,
          customerId: null,
        })
      }
      continue
    }

    const base = DISPATCH_KIND_LABEL[row.kind] ?? row.kind
    const cust = row.customer_id ? customerNameById.get(row.customer_id) : null
    out.push({
      id: row.id,
      kind: row.kind,
      recipient: row.recipient,
      pdfCount: row.pdf_ids.length,
      label: cust ? `${base} · ${cust}` : base,
      customerId: row.customer_id,
    })
  }

  return out
}
