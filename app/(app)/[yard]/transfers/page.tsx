import Link from 'next/link'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DateBar } from '@/components/fridge/date-bar'
import { OpenDayPanel } from '@/components/fridge/open-day-panel'
import { TransferBoard } from '@/components/transfers/transfer-board'
import { canWrite, requireUser } from '@/lib/auth'
import { addDays, hkToday, ISO_DATE_RE } from '@/lib/dates'
import { resolveDefaultDate } from '@/lib/fridge'
import { loadTransfersPage } from '@/lib/transfers'
import { requireYardModule } from '@/lib/yard'

export const metadata = { title: '過貨表｜港龍貨櫃' }

export default async function TransfersPage({
  params,
  searchParams,
}: {
  params: Promise<{ yard: string }>
  searchParams: Promise<{ date?: string }>
}) {
  const { role } = await requireUser()
  const yard = await requireYardModule(params, 'transfer')
  const { date: rawDate } = await searchParams
  const date = rawDate && ISO_DATE_RE.test(rawDate) ? rawDate : await resolveDefaultDate(yard.code)
  const data = await loadTransfersPage(yard.code, date)
  const writer = canWrite(role)
  const editable = writer && data.sheetStatus === 'open'
  const canOpen =
    !data.sheetStatus &&
    (data.lastDate === null ? date <= addDays(hkToday(), 1) : date === addDays(data.lastDate, 1))

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">{yard.name}</p>
          <h1 className="flex items-center gap-3 text-2xl font-bold">
            過貨表
            <Badge variant="outline">每張表 1 日</Badge>
            {data.sheetStatus === 'closed' && <Badge variant="secondary">已埋數</Badge>}
          </h1>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            建立草稿 → 原重對過吉 → 打凍／Set Point → 確認。雪櫃連動會喺確認時一次過完成。要先開日先可以改。
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateBar yard={yard.code} date={date} basePath="transfers" />
          {data.transfers.some((t) => t.status !== 'cancelled') && (
            <Button
              variant="outline"
              nativeButton={false}
              render={<Link href={`/${yard.code}/documents/transfers/${date}`} target="_blank" />}
            >
              PDF
            </Button>
          )}
        </div>
      </header>

      {!data.sheetStatus ? (
        <OpenDayPanel yard={yard.code} date={date} lastDate={data.lastDate} canOpen={canOpen} canEdit={writer} />
      ) : (
        <TransferBoard
          yard={yard.code}
          date={date}
          canEdit={editable}
          transfers={data.transfers}
          customers={data.customers}
          ladenCandidates={data.ladenCandidates}
          sheetStatus={data.sheetStatus}
        />
      )}
    </div>
  )
}
