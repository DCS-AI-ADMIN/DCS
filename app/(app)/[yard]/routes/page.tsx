import { Badge } from '@/components/ui/badge'
import { DateBar } from '@/components/fridge/date-bar'
import { RouteBoard } from '@/components/routes/route-board'
import { RouteList } from '@/components/routes/route-list'
import { QuickEntry } from '@/components/routes/quick-entry'
import { PublishButton } from '@/components/routes/publish-button'
import { canWrite, requireUser } from '@/lib/auth'
import { ISO_DATE_RE, fmtDate } from '@/lib/dates'
import { resolveDefaultDate } from '@/lib/fridge'
import { loadRoute } from '@/lib/routes'
import { getYardOrNotFound } from '@/lib/yard'

export const metadata = { title: '路線圖｜港龍貨櫃' }

export default async function RoutesPage({
  params,
  searchParams,
}: {
  params: Promise<{ yard: string }>
  searchParams: Promise<{ date?: string }>
}) {
  const { role } = await requireUser()
  const yard = await getYardOrNotFound(params)
  const { date: rawDate } = await searchParams
  const date = rawDate && ISO_DATE_RE.test(rawDate) ? rawDate : await resolveDefaultDate(yard.code)
  const writer = canWrite(role)
  const data = await loadRoute(yard.code, date)

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">{yard.name}</p>
          <h1 className="flex items-center gap-3 text-2xl font-bold">
            路線圖
            {data.status === 'published' && <Badge>已發佈</Badge>}
            {data.status === 'draft' && <Badge variant="secondary">草稿</Badge>}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateBar yard={yard.code} date={date} basePath="routes" />
          {writer && data.positions.length > 0 && (
            <PublishButton yard={yard.code} date={date} status={data.status ?? 'draft'} />
          )}
        </div>
      </header>

      {!data.hasSheet ? (
        <p className="rounded-md border bg-card p-6 text-sm text-muted-foreground">
          {fmtDate(date)} 未開日，請先喺雪櫃表開日。
        </p>
      ) : data.bays.length === 0 ? (
        <p className="rounded-md border bg-card p-6 text-sm text-muted-foreground">
          呢個場未設定底位，請管理員先設定。
        </p>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-muted-foreground">
            撳空位擺櫃，系統會按底、行、樓自動排巡櫃次序。
            {data.unplaced.length > 0
              ? ` 仲有 ${data.unplaced.length} 隻在場櫃未擺位。`
              : ' 所有在場櫃已擺位。'}
          </p>
          {writer && (
            <QuickEntry
              yard={yard.code}
              date={date}
              bays={data.bays}
              positions={data.positions}
              unplaced={data.unplaced}
            />
          )}
          <RouteBoard
            yard={yard.code}
            date={date}
            bays={data.bays}
            positions={data.positions}
            unplaced={data.unplaced}
            editable={writer}
          />
          <RouteList positions={data.positions} />
        </>
      )}
    </div>
  )
}
