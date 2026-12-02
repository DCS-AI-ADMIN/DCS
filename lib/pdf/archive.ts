import 'server-only'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { pdfResponse } from '@/lib/pdf/response'

export type PdfDocType = 'internal_fridge' | 'customer_fridge' | 'cargo_transfer' | 'fuel'

export type PdfArchiveMeta = {
  id: string
  doc_type: PdfDocType
  customer_id: string | null
  storage_path: string
  display_name: string
  revision: number
  generated_at: string
}

const BUCKET = 'pdfs'

function objectKey(storagePath: string) {
  return storagePath.startsWith(`${BUCKET}/`) ? storagePath.slice(BUCKET.length + 1) : storagePath
}

export async function listPdfArchives(yard: string, date: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('pdf_documents')
    .select('id, doc_type, customer_id, storage_path, display_name, revision, generated_at')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .returns<PdfArchiveMeta[]>()
  if (error) {
    console.error('[pdf.archive] list failed', yard, date, error.message)
    return [] as PdfArchiveMeta[]
  }
  return data ?? []
}

export async function findPdfArchive(
  yard: string,
  date: string,
  docType: PdfDocType,
  customerId: string | null = null,
) {
  const supabase = await createClient()
  let query = supabase
    .from('pdf_documents')
    .select('id, doc_type, customer_id, storage_path, display_name, revision, generated_at')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .eq('doc_type', docType)

  query = customerId ? query.eq('customer_id', customerId) : query.is('customer_id', null)

  const { data, error } = await query.maybeSingle<PdfArchiveMeta>()
  if (error) {
    console.error('[pdf.archive] find failed', yard, date, docType, error.message)
    return null
  }
  return data
}

export async function downloadPdfArchive(meta: PdfArchiveMeta) {
  const admin = createAdminClient()
  const key = objectKey(meta.storage_path)
  const { data, error } = await admin.storage.from(BUCKET).download(key)
  if (error || !data) throw error ?? new Error('storage download empty')
  const buffer = Buffer.from(await data.arrayBuffer())
  return { buffer, displayName: meta.display_name }
}

export async function sheetNeedsPdfRegen(yard: string, date: string) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from('daily_sheets')
    .select('needs_pdf_regen')
    .eq('yard_code', yard)
    .eq('business_date', date)
    .maybeSingle<{ needs_pdf_regen: boolean }>()
  if (error) {
    console.error('[pdf.archive] needs_pdf_regen lookup failed', yard, date, error.message)
    return false
  }
  return Boolean(data?.needs_pdf_regen)
}

/** Prefer archived PDF unless ?live=1 or the day needs rearchive (stale archive). */
export async function serveArchivedOrNull(
  request: Request,
  yard: string,
  date: string,
  docType: PdfDocType,
  customerId: string | null = null,
) {
  const url = new URL(request.url)
  if (url.searchParams.has('live')) return null
  if (await sheetNeedsPdfRegen(yard, date)) {
    console.error('[pdf.archive] skipping stale archive; serving live', yard, date, docType)
    return null
  }

  const meta = await findPdfArchive(yard, date, docType, customerId)
  if (!meta) return null

  try {
    const { buffer, displayName } = await downloadPdfArchive(meta)
    return pdfResponse(buffer, displayName, url.searchParams.has('download'))
  } catch (err) {
    console.error('[pdf.archive] download failed, falling back to live', meta.storage_path, err)
    return null
  }
}

export async function clearNeedsPdfRegen(yard: string, date: string) {
  const admin = createAdminClient()
  const { error } = await admin
    .from('daily_sheets')
    .update({ needs_pdf_regen: false })
    .eq('yard_code', yard)
    .eq('business_date', date)
  if (error) throw error
}
