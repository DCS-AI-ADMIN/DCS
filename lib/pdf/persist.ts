import 'server-only'
import { createAdminClient } from '@/lib/supabase/admin'
import { clearNeedsPdfRegen, type PdfDocType } from '@/lib/pdf/archive'
import { loadCustomerSheetIndex } from '@/lib/pdf/data'
import { renderCustomerSheetPdf, renderInternalSheetPdf } from '@/lib/pdf/render'

const BUCKET = 'pdfs'

function objectPath(yard: string, date: string, displayName: string) {
  return `${yard}/${date}/${displayName}`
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
  const key = objectPath(args.yard, args.date, args.displayName)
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

/** Best-effort: generate + store closed-day PDFs. Never throws to callers. */
export async function persistClosingPdfs(yard: string, date: string, generatedBy: string | null) {
  const results = { internal: false, customers: 0, errors: [] as string[] }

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

  if (results.errors.length === 0 && (results.internal || results.customers > 0)) {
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
