import 'server-only'
import { assertFridgeSheetCompleteForEmail } from '@/lib/fridge-fill-estimated'
import { createAdminClient } from '@/lib/supabase/admin'
import { listPdfArchives, type PdfArchiveMeta } from '@/lib/pdf/archive'
import { parseEmailList } from '@/lib/emails'
import { EMAIL_RE } from '@/lib/username'
import {
  DISPATCH_KIND_LABEL,
  bundlePartPickerId,
  type DispatchKind,
} from '@/lib/mail/dispatch-shared'

export type { DispatchKind } from '@/lib/mail/dispatch-shared'
export {
  DISPATCH_KIND_LABEL,
  bundlePartPickerId,
  expandClosingPickerItems,
  parseDispatchPickerId,
} from '@/lib/mail/dispatch-shared'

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
  const supabase = createAdminClient()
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

const COMPANY_PACK_KINDS = new Set<DispatchKind>(['internal_fridge', 'fuel', 'internal_bundle'])

/** Drop fridge/fuel rows for an old yard address so a changed 內部寄件電郵 does not leave a second copy. */
async function dropStaleCompanyPacks(yard: string, date: string, planned: Planned[], existing: EmailDispatch[]) {
  const keep = new Set(
    planned
      .filter((row) => COMPANY_PACK_KINDS.has(row.kind))
      .map((row) => dispatchKey(row.kind, row.recipient, null)),
  )
  if (keep.size === 0) return
  const staleIds = existing
    .filter(
      (row) =>
        COMPANY_PACK_KINDS.has(row.kind) &&
        !keep.has(dispatchKey(row.kind, row.recipient, row.customer_id ?? null)),
    )
    .map((row) => row.id)
  if (staleIds.length === 0) return
  const admin = createAdminClient()
  const { error } = await admin.from('email_dispatches').delete().in('id', staleIds)
  if (error) throw error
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
  const supabase = createAdminClient()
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
    ...validEmails(parseEmailList(yardRow?.email)),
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
  await dropStaleCompanyPacks(yard, date, mergedPlanned, existing)
  const keptExisting = existing.filter((row) => {
    if (!COMPANY_PACK_KINDS.has(row.kind)) return true
    return mergedPlanned.some(
      (planned) =>
        planned.kind === row.kind &&
        planned.recipient === row.recipient &&
        (planned.customer_id ?? null) === (row.customer_id ?? null),
    )
  })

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
      keptExisting.filter((row) => row.kind !== 'internal_bundle'),
      resetSent,
      true,
    )
    // Drop pre-068 customer rows that have no customer_id (they duplicate the named ones)
    await admin
      .from('email_dispatches')
      .delete()
      .eq('yard_code', yard)
      .eq('business_date', date)
      .in('kind', ['customer_sheet', 'customer_transfer'])
      .is('customer_id', null)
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

function classifyBundlePdf(
  pdfId: string,
  archivesById: Map<string, Pick<PdfArchiveMeta, 'id' | 'doc_type'>>,
  index: number,
  total: number,
): 'internal_fridge' | 'fuel' {
  const docType = archivesById.get(pdfId)?.doc_type
  if (docType === 'fuel') return 'fuel'
  if (docType === 'internal_fridge') return 'internal_fridge'
  // No meta: with 2 attachments assume fridge then fuel (historic pack order varies — prefer
  // fuel last). With other counts, odd indices → fuel.
  if (total === 2) return index === 0 ? 'internal_fridge' : 'fuel'
  return index % 2 === 0 ? 'internal_fridge' : 'fuel'
}

/** Rows the 埋數 / 文件庫 picker can show, including already-sent mail so it can be chosen again. */
export async function listEmailPickerItems(yard: string, date: string) {
  const rows = await listEmailDispatches(yard, date)
  const visible = rows.filter(
    (r) =>
      r.kind !== 'customer_sheet_interim' &&
      (r.status === 'pending' || r.status === 'failed' || r.status === 'sent'),
  )
  const customerIds = [...new Set(visible.map((r) => r.customer_id).filter((id): id is string => Boolean(id)))]
  const pdfIds = [...new Set(visible.flatMap((r) => r.pdf_ids))]
  const nameById = new Map<string, string>()
  const archivesById = new Map<string, { id: string; doc_type: PdfArchiveMeta['doc_type'] }>()
  const supabase = createAdminClient()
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
    const { data: pdfs, error: pdfErr } = await supabase
      .from('pdf_documents')
      .select('id, doc_type')
      .in('id', pdfIds)
      .returns<{ id: string; doc_type: PdfArchiveMeta['doc_type'] }[]>()
    if (pdfErr) console.error('[mail.dispatch] pdf meta lookup failed', pdfErr.message)
    for (const pdf of pdfs ?? []) archivesById.set(pdf.id, pdf)
    if (archivesById.size < pdfIds.length) {
      const admin = createAdminClient()
      const missing = pdfIds.filter((id) => !archivesById.has(id))
      const { data: adminPdfs } = await admin
        .from('pdf_documents')
        .select('id, doc_type')
        .in('id', missing)
        .returns<{ id: string; doc_type: PdfArchiveMeta['doc_type'] }[]>()
      for (const pdf of adminPdfs ?? []) archivesById.set(pdf.id, pdf)
    }
  }
  return expandDispatchesForPicker(visible, archivesById, nameById)
}

/** Turn DB rows into picker rows; legacy 雪櫃表＋油表 always becomes separate checkboxes. */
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

  // Prefer named customer rows; hide legacy customer_sheet/transfer with null customer_id
  // when the same recipient already has a named row (same PDF or same kind).
  const namedCustomerKeys = new Set(
    rows
      .filter(
        (r) =>
          (r.kind === 'customer_sheet' || r.kind === 'customer_transfer') && r.customer_id,
      )
      .map((r) => `${r.kind}::${r.recipient}`),
  )

  for (const row of rows) {
    if (
      (row.kind === 'customer_sheet' || row.kind === 'customer_transfer') &&
      !row.customer_id &&
      namedCustomerKeys.has(`${row.kind}::${row.recipient}`)
    ) {
      continue
    }

    if (row.kind === 'internal_bundle') {
      const fridgePdfIds: string[] = []
      const fuelPdfIds: string[] = []
      row.pdf_ids.forEach((pdfId, index) => {
        const part = classifyBundlePdf(pdfId, archivesById, index, row.pdf_ids.length)
        if (part === 'fuel') fuelPdfIds.push(pdfId)
        else fridgePdfIds.push(pdfId)
      })

      // Always emit separate rows when the legacy pack has any PDFs — never show「雪櫃表＋油表」
      if (fridgePdfIds.length) {
        out.push({
          id: bundlePartPickerId(row.id, 'internal_fridge'),
          kind: 'internal_fridge',
          recipient: row.recipient,
          pdfCount: fridgePdfIds.length,
          label: DISPATCH_KIND_LABEL.internal_fridge,
          customerId: null,
        })
      }
      if (fuelPdfIds.length) {
        out.push({
          id: bundlePartPickerId(row.id, 'fuel'),
          kind: 'fuel',
          recipient: row.recipient,
          pdfCount: fuelPdfIds.length,
          label: DISPATCH_KIND_LABEL.fuel,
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

export function closingMailKey(kind: string, recipient: string, customerId: string | null) {
  return `${kind}::${recipient}::${customerId ?? ''}`
}

/** Recipients that 埋數 can offer before PDFs exist. */
export async function previewClosingEmailPlan(yard: string, date: string) {
  try {
    return await previewClosingEmailPlanInner(yard, date)
  } catch (err) {
    console.error('[mail.dispatch] closing preview failed', yard, date, err)
    return []
  }
}

async function previewClosingEmailPlanInner(yard: string, date: string) {
  const supabase = createAdminClient()
  const [{ data: yardRow }, { data: logs }, { data: transfers }, { data: companyCustomers }] = await Promise.all([
    supabase.from('yards').select('email, modules').eq('code', yard).maybeSingle<{ email: string | null; modules: string[] | null }>(),
    supabase
      .from('internal_fridge_logs')
      .select('customer_id, customer:customers(id, name, short_code, emails, print_customer_sheet)')
      .eq('yard_code', yard)
      .lte('entry_date', date)
      .or(`exit_date.is.null,exit_date.gte.${date}`),
    supabase
      .from('cargo_transfers')
      .select('customer_id')
      .eq('yard_code', yard)
      .eq('transfer_date', date)
      .neq('status', 'cancelled'),
    supabase
      .from('customers')
      .select('id, name, short_code, emails')
      .eq('short_code', 'DCS')
      .eq('is_active', true)
      .returns<{ id: string; name: string; short_code: string | null; emails: string[] }[]>(),
  ])

  const items: {
    id: string
    kind: DispatchKind
    recipient: string
    pdfCount: number
    label: string
    customerId: string | null
  }[] = []
  const seen = new Set<string>()
  const push = (kind: DispatchKind, recipient: string, customerId: string | null, label: string, pdfCount: number) => {
    const id = closingMailKey(kind, recipient, customerId)
    if (seen.has(id)) return
    seen.add(id)
    items.push({ id, kind, recipient, pdfCount, label, customerId })
  }

  const companyRecipients = new Set<string>([
    ...validEmails(parseEmailList(yardRow?.email)),
    ...(companyCustomers ?? []).flatMap((c) => validEmails(c.emails)),
  ])
  const hasFuel = !yardRow?.modules?.length || yardRow.modules.includes('fuel')
  for (const email of companyRecipients) {
    push('internal_fridge', email, null, DISPATCH_KIND_LABEL.internal_fridge, 1)
    if (hasFuel) push('fuel', email, null, DISPATCH_KIND_LABEL.fuel, 1)
  }

  for (const log of logs ?? []) {
    const customer = (Array.isArray(log.customer) ? log.customer[0] : log.customer) as {
      id: string
      name: string
      short_code: string | null
      emails: string[] | null
      print_customer_sheet: boolean
    } | null
    if (!customer?.print_customer_sheet) continue
    if ((customer.short_code ?? '').trim().toUpperCase() === 'DCS' || customer.name === '公司') continue
    const tag = (customer.short_code ?? '').trim() || customer.name
    for (const email of validEmails(customer.emails)) {
      push('customer_sheet', email, customer.id, `${DISPATCH_KIND_LABEL.customer_sheet} · ${tag}`, 1)
    }
  }

  const transferCustomerIds = [...new Set((transfers ?? []).map((r) => r.customer_id).filter(Boolean))]
  if (transferCustomerIds.length) {
    const { data: transferCustomers } = await supabase
      .from('customers')
      .select('id, name, short_code, emails, print_transfer_sheet')
      .in('id', transferCustomerIds)
      .returns<
        {
          id: string
          name: string
          short_code: string | null
          emails: string[] | null
          print_transfer_sheet: boolean
        }[]
      >()
    for (const customer of transferCustomers ?? []) {
      if (!customer.print_transfer_sheet) continue
      const tag = (customer.short_code ?? '').trim() || customer.name
      for (const email of validEmails(customer.emails)) {
        push('customer_transfer', email, customer.id, `${DISPATCH_KIND_LABEL.customer_transfer} · ${tag}`, 1)
      }
    }
  }

  return items
}

