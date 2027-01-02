import { canWrite, requireUser } from '@/lib/auth'
import { resolveConfigString } from '@/lib/config'
import { createClient } from '@/lib/supabase/server'
import { getYardOrNotFound } from '@/lib/yard'
import { yardHasModule } from '@/lib/yard-modules'
import type { EmailDispatch } from '@/lib/mail/dispatch'
import { isMailConfigured } from '@/lib/mail/send'
import type { PdfArchiveMeta } from '@/lib/pdf/archive'
import { loadCustomerSheetIndexesForDates } from '@/lib/pdf/data'
import { rebuildOpenCustomerSheets } from '@/lib/customer-sheet-interim'
import { hkNowAsOf } from '@/lib/customer-sheet-asof'
import {
  emptyYardPdfExportPaths,
  pdfExportPathKey,
  type YardPdfExportPaths,
} from '@/lib/pdf-export-paths'
import { DocumentDay } from '@/components/documents/document-day'

export const metadata = { title: 'PDF 文件庫｜港龍貨櫃' }

const DAYS_SHOWN = 14

export default async function DocumentsPage({ params }: { params: Promise<{ yard: string }> }) {
  const session = await requireUser()
  const yard = await getYardOrNotFound(params)
  const supabase = await createClient()
  const showFuel = yardHasModule(yard, 'fuel')
  const showTransfer = yardHasModule(yard, 'transfer')
  const writer = canWrite(session.role)
  const mailReady = await isMailConfigured(session.user.id)

  const { data: sheets } = await supabase
    .from('daily_sheets')
    .select('business_date, status, operator_name, needs_pdf_regen')
    .eq('yard_code', yard.code)
    .order('business_date', { ascending: false })
    .limit(DAYS_SHOWN)
    .returns<
      {
        business_date: string
        status: 'open' | 'closed'
        operator_name: string | null
        needs_pdf_regen: boolean
      }[]
    >()

  const sheetList = sheets ?? []
  const allDates = sheetList.map((s) => s.business_date)
  const closedDates = sheetList.filter((s) => s.status === 'closed').map((s) => s.business_date)
  const openDates = sheetList.filter((s) => s.status === 'open').map((s) => s.business_date)

  if (writer) {
    for (const openDate of openDates) {
      try {
        await rebuildOpenCustomerSheets(yard.code, openDate)
      } catch (err) {
        console.error('[documents] interim rebuild failed', yard.code, openDate, err)
      }
    }
  }

  const loadPdfPaths = async (): Promise<YardPdfExportPaths> => {
    const paths = emptyYardPdfExportPaths()
    const [sheets, transfer] = await Promise.all([
      resolveConfigString(pdfExportPathKey('sheets'), yard.code, ''),
      resolveConfigString(pdfExportPathKey('transfer'), yard.code, ''),
    ])
    paths.sheets = sheets
    paths.transfer = transfer
    return paths
  }

  const [customerIndexes, archivesRes, dispatchesRes, transfersRes, pdfPaths] = await Promise.all([
    loadCustomerSheetIndexesForDates(yard.code, allDates),
    closedDates.length
      ? supabase
          .from('pdf_documents')
          .select('id, doc_type, customer_id, storage_path, display_name, revision, generated_at, business_date')
          .eq('yard_code', yard.code)
          .in('business_date', closedDates)
          .returns<(PdfArchiveMeta & { business_date: string })[]>()
      : Promise.resolve({ data: [] as (PdfArchiveMeta & { business_date: string })[], error: null }),
    closedDates.length
      ? supabase
          .from('email_dispatches')
          .select('id, kind, recipient, pdf_ids, status, error, sent_at, customer_id, business_date')
          .eq('yard_code', yard.code)
          .in('business_date', closedDates)
          .returns<(EmailDispatch & { business_date: string })[]>()
      : Promise.resolve({ data: [] as (EmailDispatch & { business_date: string })[], error: null }),
    showTransfer && allDates.length
      ? supabase
          .from('cargo_transfers')
          .select('transfer_date, customer_id, customer_name, status')
          .eq('yard_code', yard.code)
          .in('transfer_date', allDates)
          .eq('status', 'confirmed')
          .returns<{ transfer_date: string; customer_id: string | null; customer_name: string; status: string }[]>()
      : Promise.resolve({
          data: [] as { transfer_date: string; customer_id: string | null; customer_name: string; status: string }[],
          error: null,
        }),
    loadPdfPaths(),
  ])
  const transferExportRoot = pdfPaths.transfer
  const sheetsExportRoot = pdfPaths.sheets

  if (archivesRes.error) console.error('[documents] archives batch failed', archivesRes.error.message)
  if (dispatchesRes.error) console.error('[documents] dispatches batch failed', dispatchesRes.error.message)
  if (transfersRes.error) console.error('[documents] transfers batch failed', transfersRes.error.message)

  const archivesByDate = new Map<string, PdfArchiveMeta[]>()
  for (const row of archivesRes.data ?? []) {
    const { business_date, ...meta } = row
    const list = archivesByDate.get(business_date) ?? []
    list.push(meta)
    archivesByDate.set(business_date, list)
  }

  const dispatchesByDate = new Map<string, EmailDispatch[]>()
  for (const row of dispatchesRes.data ?? []) {
    const { business_date, ...dispatch } = row
    const list = dispatchesByDate.get(business_date) ?? []
    list.push(dispatch)
    dispatchesByDate.set(business_date, list)
  }

  const transferCustomersByDate = new Map<
    string,
    { customerId: string | null; customerName: string; archivedRevision: number | null }[]
  >()
  for (const row of transfersRes.data ?? []) {
    const list = transferCustomersByDate.get(row.transfer_date) ?? []
    const key = row.customer_id ?? `name:${row.customer_name}`
    if (!list.some((c) => (c.customerId ?? `name:${c.customerName}`) === key)) {
      list.push({ customerId: row.customer_id, customerName: row.customer_name, archivedRevision: null })
    }
    transferCustomersByDate.set(row.transfer_date, list)
  }

  const days = sheetList.map((sheet) => {
    const archives = sheet.status === 'closed' ? (archivesByDate.get(sheet.business_date) ?? []) : []
    const customers = customerIndexes.get(sheet.business_date) ?? []
    const dispatches =
      sheet.status === 'closed'
        ? (dispatchesByDate.get(sheet.business_date) ?? []).filter((row) => row.kind !== 'customer_sheet_interim')
        : []
    const internal = archives.find((a) => a.doc_type === 'internal_fridge' && !a.customer_id)
    const byCustomer = new Map(
      archives.filter((a) => a.doc_type === 'customer_fridge' && a.customer_id).map((a) => [a.customer_id!, a]),
    )
    const transferArchived = new Map(
      archives
        .filter((a) => a.doc_type === 'cargo_transfer' && a.customer_id)
        .map((a) => [a.customer_id!, a]),
    )
    const transferCustomers = (transferCustomersByDate.get(sheet.business_date) ?? []).map((t) => ({
      ...t,
      archivedRevision: t.customerId ? (transferArchived.get(t.customerId)?.revision ?? null) : null,
    }))

    return {
      ...sheet,
      customers: customers.map((c) => ({
        ...c,
        archivedRevision: byCustomer.get(c.id)?.revision ?? null,
      })),
      showFuel,
      transferCount: transferCustomers.length,
      transferCustomers,
      archiveCount: archives.length,
      internalRevision: internal?.revision ?? null,
      canRearchive: writer,
      canQueueEmail: writer,
      canSendEmail: writer && mailReady,
      canFill: writer,
      dispatches,
      asOf: sheet.status === 'open' ? hkNowAsOf() : null,
    }
  })

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <span className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {yard.code} 場 · {yard.name}
        </span>
        <h1 className="text-2xl font-bold text-balance">PDF 文件庫</h1>
        <p className="text-sm text-muted-foreground">
          埋數後會封存 PDF，並自動寄畀已開電郵設定嘅客戶。文件庫可重寄失敗／補寄。
          {!mailReady && session.role === 'admin'
            ? ' 寄信需喺用戶管理填 Gmail App Password，或設定 GMAIL_USER／GMAIL_APP_PASSWORD。'
            : ''}
        </p>
      </header>

      {days.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-card p-8 text-sm text-muted-foreground">未有雪櫃表。</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {days.map((day, index) => (
            <li key={day.business_date}>
              <DocumentDay
                yard={yard.code}
                day={day}
                defaultOpen={index < 2 || day.needs_pdf_regen}
                transferExportRoot={transferExportRoot}
                sheetsExportRoot={sheetsExportRoot}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
