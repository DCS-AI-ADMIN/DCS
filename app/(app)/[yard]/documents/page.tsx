import { requireUser } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { getYardOrNotFound } from '@/lib/yard'
import { yardHasModule } from '@/lib/yard-modules'
import { loadCustomerSheetIndex } from '@/lib/pdf/data'
import { DocumentDay } from '@/components/documents/document-day'

export const metadata = { title: 'PDF 文件庫｜港龍貨櫃' }

const DAYS_SHOWN = 14

export default async function DocumentsPage({ params }: { params: Promise<{ yard: string }> }) {
  await requireUser()
  const yard = await getYardOrNotFound(params)
  const supabase = await createClient()
  const showFuel = yardHasModule(yard, 'fuel')
  const showTransfer = yardHasModule(yard, 'transfer')

  const { data: sheets } = await supabase
    .from('daily_sheets')
    .select('business_date, status, operator_name')
    .eq('yard_code', yard.code)
    .order('business_date', { ascending: false })
    .limit(DAYS_SHOWN)
    .returns<{ business_date: string; status: 'open' | 'closed'; operator_name: string | null }[]>()

  const days = await Promise.all(
    (sheets ?? []).map(async (sheet) => {
      const [customers, transferRes] = await Promise.all([
        sheet.status === 'closed' ? loadCustomerSheetIndex(yard.code, sheet.business_date) : Promise.resolve([]),
        showTransfer
          ? supabase
              .from('cargo_transfers')
              .select('transfer_id', { count: 'exact', head: true })
              .eq('yard_code', yard.code)
              .eq('transfer_date', sheet.business_date)
              .neq('status', 'cancelled')
          : Promise.resolve({ count: 0 }),
      ])

      return {
        ...sheet,
        customers,
        showFuel,
        transferCount: transferRes.count ?? 0,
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
          內部雪櫃表、油表同過貨表可即時產出；客戶雪櫃表要埋數後先會生成，檔名用客戶英文簡寫。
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
