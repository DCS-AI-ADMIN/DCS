import { canWrite, requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { getYardOrNotFound } from '@/lib/yard'
import { yardHasModule } from '@/lib/yard-modules'
import { listEmailDispatches } from '@/lib/mail/dispatch'
import { listPdfArchives } from '@/lib/pdf/archive'
import { loadCustomerSheetIndex } from '@/lib/pdf/data'
import { DocumentDay } from '@/components/documents/document-day'

export const metadata = { title: 'PDF 文件庫｜港龍貨櫃' }

const DAYS_SHOWN = 14

export default async function DocumentsPage({ params }: { params: Promise<{ yard: string }> }) {
  const { role } = await requireUser()
  const yard = await getYardOrNotFound(params)
  const supabase = await createClient()
  const showFuel = yardHasModule(yard, 'fuel')
  const showTransfer = yardHasModule(yard, 'transfer')
  const writer = canWrite(role)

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

  const days = await Promise.all(
    (sheets ?? []).map(async (sheet) => {
      const [customers, transferRes, archives, dispatches] = await Promise.all([
        sheet.status === 'closed' ? loadCustomerSheetIndex(yard.code, sheet.business_date) : Promise.resolve([]),
        showTransfer
          ? supabase
              .from('cargo_transfers')
              .select('transfer_id', { count: 'exact', head: true })
              .eq('yard_code', yard.code)
              .eq('transfer_date', sheet.business_date)
              .neq('status', 'cancelled')
          : Promise.resolve({ count: 0 }),
        sheet.status === 'closed' ? listPdfArchives(yard.code, sheet.business_date) : Promise.resolve([]),
        sheet.status === 'closed' ? listEmailDispatches(yard.code, sheet.business_date) : Promise.resolve([]),
      ])

      const internal = archives.find((a) => a.doc_type === 'internal_fridge' && !a.customer_id)
      const byCustomer = new Map(
        archives.filter((a) => a.doc_type === 'customer_fridge' && a.customer_id).map((a) => [a.customer_id!, a]),
      )

      return {
        ...sheet,
        customers: customers.map((c) => ({
          ...c,
          archivedRevision: byCustomer.get(c.id)?.revision ?? null,
        })),
        showFuel,
        transferCount: transferRes.count ?? 0,
        archiveCount: archives.length,
        internalRevision: internal?.revision ?? null,
        canRearchive: writer,
        canQueueEmail: writer,
        dispatches,
      }
    }),
  )

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <span className="font-mono text-xs font-medium uppercase tracking-wider text-muted-foreground">
          {yard.code} 場 · {yard.name}
        </span>
        <h1 className="text-2xl font-bold text-balance">PDF 文件庫</h1>
        <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
          埋數後會封存內部／客戶雪櫃表；有封存就讀 Storage。可建立寄件清單（暫只排隊，未接電郵服務）。
        </p>
      </header>

      {days.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-card p-8 text-sm text-muted-foreground">未有雪櫃表。</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {days.map((day) => (
            <li key={day.business_date}>
              <DocumentDay yard={yard.code} day={day} />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
