import 'server-only'
import { fillEstimatedReadingsForDay } from '@/lib/fridge-fill-estimated'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'
import { clearNeedsPdfRegen, type PdfDocType } from '@/lib/pdf/archive'
import { loadCustomerSheetIndex } from '@/lib/pdf/data'
import {
  renderAllCustomerTransferPdfs,
  renderCustomerSheetPdf,
  renderFuelSheetPdf,
  renderInternalSheetPdf,
  renderTransferSheetPdf,
} from '@/lib/pdf/render'
import { yardHasModule } from '@/lib/yard-modules'

const BUCKET = 'pdfs'

function objectPath(yard: string, date: string, docType: PdfDocType, customerId: string | null) {
  // ASCII-only storage keys; human filename stays in display_name.
  const leaf = customerId ? `${docType}_${customerId}.pdf` : `${docType}.pdf`
  return `${yard}/${date}/${leaf}`
}

function logicalPath(objectKey: string) {
  return `${BUCKET}/${objectKey}`
}

async function upsertPdfDocument(args: {
  docType: PdfDocType
  yard: string
  date: string
  customerId: string | null
  storagePath: string
  displayName: string
  generatedBy: string | null
}) {
  const admin = createAdminClient()
  let query = admin
    .from('pdf_documents')
    .select('id, revision')
    .eq('doc_type', args.docType)
    .eq('yard_code', args.yard)
    .eq('business_date', args.date)

  query = args.customerId ? query.eq('customer_id', args.customerId) : query.is('customer_id', null)

  const { data: existing, error: selectError } = await query.maybeSingle<{ id: string; revision: number }>()
  if (selectError) throw selectError

  if (existing) {
    const { error } = await admin
      .from('pdf_documents')
      .update({
        storage_path: args.storagePath,
        display_name: args.displayName,
        revision: existing.revision + 1,
        generated_at: new Date().toISOString(),
        generated_by: args.generatedBy,
      })
      .eq('id', existing.id)
    if (error) throw error
    return existing.id
  }

  const { data, error } = await admin
    .from('pdf_documents')
    .insert({
      doc_type: args.docType,
      yard_code: args.yard,
      business_date: args.date,
      customer_id: args.customerId,
      storage_path: args.storagePath,
      display_name: args.displayName,
      revision: 1,
      generated_by: args.generatedBy,
    })
    .select('id')
    .single<{ id: string }>()
  if (error) throw error
  return data.id
}

async function uploadAndRecord(args: {
  docType: PdfDocType
  yard: string
  date: string
  customerId: string | null
  displayName: string
  buffer: Buffer | Uint8Array
  generatedBy: string | null
}) {
  const admin = createAdminClient()
  const key = objectPath(args.yard, args.date, args.docType, args.customerId)
  const { error: uploadError } = await admin.storage.from(BUCKET).upload(key, args.buffer, {
    contentType: 'application/pdf',
    upsert: true,
  })
  if (uploadError) throw uploadError

  return upsertPdfDocument({
    docType: args.docType,
    yard: args.yard,
    date: args.date,
    customerId: args.customerId,
    storagePath: logicalPath(key),
    displayName: args.displayName,
    generatedBy: args.generatedBy,
  })
}

async function rebuildCustomerSheetsForPersist(yard: string, date: string) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  const client = user ? supabase : createAdminClient()
  const { error } = await client.rpc('rebuild_customer_fridge_logs', {
    p_yard: yard,
    p_date: date,
  })
  if (error) throw error
}

/** Best-effort: generate + store closed-day PDFs. Never throws to callers. */
export async function persistClosingPdfs(yard: string, date: string, generatedBy: string | null) {
  const results = { internal: false, customers: 0, fuel: false, transfer: false, errors: [] as string[] }

  const admin = createAdminClient()
  const { data: yardRow } = await admin
    .from('yards')
    .select('modules')
    .eq('code', yard)
    .maybeSingle<{ modules: string[] | null }>()

  // 封存前先補空白溫度（Set Point 估算），再重建客戶表，避免客戶表退回 SET POINT
  try {
    const fill = await fillEstimatedReadingsForDay(yard, date)
    if (fill.filled > 0) {
      console.info('[pdf.persist] filled estimated readings', yard, date, fill)
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[pdf.persist] fill estimated failed', yard, date, message)
    results.errors.push(`fill: ${message}`)
  }

  try {
    await rebuildCustomerSheetsForPersist(yard, date)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[pdf.persist] rebuild customer sheets failed', yard, date, message)
    results.errors.push(`rebuild: ${message}`)
  }

  try {
    const internal = await renderInternalSheetPdf(yard, date)
    if (internal) {
      await uploadAndRecord({
        docType: 'internal_fridge',
        yard,
        date,
        customerId: null,
        displayName: internal.displayName,
        buffer: internal.buffer,
        generatedBy,
      })
      results.internal = true
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[pdf.persist] internal failed', yard, date, message)
    results.errors.push(`internal: ${message}`)
  }

  try {
    const customers = await loadCustomerSheetIndex(yard, date)
    for (const customer of customers) {
      try {
        const rendered = await renderCustomerSheetPdf(yard, date, customer.id)
        if (!rendered) continue
        await uploadAndRecord({
          docType: 'customer_fridge',
          yard,
          date,
          customerId: customer.id,
          displayName: rendered.displayName,
          buffer: rendered.buffer,
          generatedBy,
        })
        results.customers += 1
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        console.error('[pdf.persist] customer failed', yard, date, customer.id, message)
        results.errors.push(`customer ${customer.id}: ${message}`)
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    console.error('[pdf.persist] customer index failed', yard, date, message)
    results.errors.push(`index: ${message}`)
  }

  if (yardHasModule(yardRow ?? {}, 'fuel')) {
    try {
      const fuel = await renderFuelSheetPdf(yard, date)
      if (fuel) {
        await uploadAndRecord({
          docType: 'fuel',
          yard,
          date,
          customerId: null,
          displayName: fuel.displayName,
          buffer: fuel.buffer,
          generatedBy,
        })
        results.fuel = true
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[pdf.persist] fuel failed', yard, date, message)
      results.errors.push(`fuel: ${message}`)
    }
  }

  if (yardHasModule(yardRow ?? {}, 'transfer')) {
    try {
      const customerTransfers = await renderAllCustomerTransferPdfs(yard, date)
      for (const rendered of customerTransfers) {
        try {
          await uploadAndRecord({
            docType: 'cargo_transfer',
            yard,
            date,
            customerId: rendered.customerId,
            displayName: rendered.displayName,
            buffer: rendered.buffer,
            generatedBy,
          })
          results.transfer = true
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err)
          console.error('[pdf.persist] transfer customer failed', yard, date, rendered.customerName, message)
          results.errors.push(`transfer ${rendered.customerName}: ${message}`)
        }
      }
      // Also keep an internal day overview archive (customer_id null) when there is activity
      const overview = await renderTransferSheetPdf(yard, date)
      if (overview) {
        await uploadAndRecord({
          docType: 'cargo_transfer',
          yard,
          date,
          customerId: null,
          displayName: overview.displayName,
          buffer: overview.buffer,
          generatedBy,
        })
        results.transfer = true
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[pdf.persist] transfer failed', yard, date, message)
      results.errors.push(`transfer: ${message}`)
    }
  }

  const wroteSomething = results.internal || results.customers > 0 || results.fuel || results.transfer
  if (results.errors.length === 0 && wroteSomething) {
    try {
      await clearNeedsPdfRegen(yard, date)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error('[pdf.persist] clear needs_pdf_regen failed', yard, date, message)
      results.errors.push(`clear flag: ${message}`)
    }
  }

  return results
}
