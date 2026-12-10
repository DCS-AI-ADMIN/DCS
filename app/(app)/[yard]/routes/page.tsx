import Link from 'next/link'
import { LayoutGrid, ListOrdered, Thermometer } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { DateBar } from '@/components/fridge/date-bar'
import { RouteBoard } from '@/components/routes/route-board'
import { RouteListEditor } from '@/components/routes/route-list-editor'
import { RouteReading } from '@/components/routes/route-reading'
import { RouteListHint } from '@/components/routes/route-list-hint'
import { ClearRouteButton } from '@/components/routes/clear-route-button'
import { TempLayoutButton } from '@/components/routes/temp-layout-button'
import { canWrite, requireUser } from '@/lib/auth'
import { ISO_DATE_RE, fmtDate } from '@/lib/dates'
import { resolveDefaultDate } from '@/lib/fridge'
import { loadRoute } from '@/lib/routes'
import { requireYardModule } from '@/lib/yard'
import { cn } from '@/lib/utils'

export const metadata = { title: '路線圖｜港龍貨櫃' }
export const maxDuration = 300

const TABS = [
  { key: 'list', label: '列表清單', icon: ListOrdered },
  { key: 'board', label: '視覺圖', icon: LayoutGrid },
  { key: 'reading', label: '抄溫度', icon: Thermometer },
] as const
type Tab = (typeof TABS)[number]['key']

export default async function RoutesPage({
  params,
  searchParams,
}: {
  params: Promise<{ yard: string }>
  searchParams: Promise<{ date?: string; tab?: string; slot?: string; view?: string; entryBay?: string; entryRow?: string }>
}) {
  const { role } = await requireUser()
  const yard = await requireYardModule(params, 'route_map')
  const { date: rawDate, tab: rawTab, slot, view, entryBay: rawEntryBay, entryRow: rawEntryRow } = await searchParams
  const date = rawDate && ISO_DATE_RE.test(rawDate) ? rawDate : await resolveDefaultDate(yard.code)
  const tab: Tab = TABS.some((t) => t.key === rawTab) ? (rawTab as Tab) : 'list'
  const writer = canWrite(role)
  const data = await loadRoute(yard.code, date, { slot, writer })
  const listLocked = data.status === 'published'
  const entryBay = data.bays.some((b) => b.code === rawEntryBay) ? (rawEntryBay ?? null) : null
  const entryRowParsed = rawEntryRow && /^[1-9]\d?$/.test(rawEntryRow) ? Number(rawEntryRow) : null
  const entryBaySpec = data.bays.find((b) => b.code === entryBay)
  const entryRow = entryBaySpec && entryRowParsed && entryRowParsed <= entryBaySpec.rowCount ? entryRowParsed : null

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">{yard.name}</p>
          <h1 className="flex items-center gap-3 text-2xl font-bold">
            路線圖
            {data.status === 'published' && <Badge>已鎖定</Badge>}
            {data.status === 'draft' && <Badge variant="secondary">修改中</Badge>}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DateBar yard={yard.code} date={date} basePath="routes" />
          {writer && data.positions.length > 0 && (
            <ClearRouteButton yard={yard.code} date={date} count={data.positions.length} />
          )}
        </div>
      </header>

      {!data.hasSheet ? (
        <p className="rounded-md border bg-card p-6 text-sm text-muted-foreground">
          {fmtDate(date)} 未開日，請先喺雪櫃表開日。
        </p>
      ) : data.bays.length === 0 ? (
        <p className="rounded-md border bg-card p-6 text-sm text-muted-foreground">呢個場未設定底位，請管理員先設定。</p>
      ) : (
        <>
          <nav aria-label="路線圖檢視" className="grid grid-cols-3 gap-1 rounded-lg border bg-muted p-1">
            {TABS.map((t) => {
              const Icon = t.icon
              const active = t.key === tab
              const href = `/${yard.code}/routes?date=${date}&tab=${t.key}${t.key !== 'list' && data.slot ? `&slot=${data.slot}` : ''}`
              return (
                <Link
                  key={t.key}
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-sm font-medium transition-colors',
                    active ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Icon className="size-4" aria-hidden="true" />
                  {t.label}
                </Link>
              )
            })}
          </nav>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm leading-relaxed text-muted-foreground">
              {data.carriedOver > 0 && `已沿用上次路線圖 ${data.carriedOver} 個位（離場及過貨已剔走）。`}
              {data.unplaced.length > 0 ? `仲有 ${data.unplaced.length} 隻在場櫃未擺位。` : '所有在場櫃已擺位。'}
            </p>
            {writer && <TempLayoutButton yard={yard.code} bays={data.bays} />}
          </div>

          {tab === 'list' && (
            <>
              {writer && data.positions.length > 0 && (
                <RouteListHint
                  yard={yard.code}
                  date={date}
                  status={data.status ?? 'draft'}
                  locked={listLocked}
                />
              )}
              <RouteListEditor
                yard={yard.code}
                date={date}
                bays={data.bays}
                positions={data.positions}
                unplaced={data.unplaced}
                editable={writer && !listLocked}
                entryBay={entryBay}
                entryRow={entryRow}
              />
            </>
          )}
          {tab === 'board' && (
            <RouteBoard
              yard={yard.code}
              date={date}
              bays={data.bays}
              positions={data.positions}
              unplaced={data.unplaced}
              slots={data.slots}
              slot={data.slot}
              editable={writer}
            />
          )}
          {tab === 'reading' && (
            <RouteReading
              yard={yard.code}
              date={date}
              bays={data.bays}
              positions={data.positions}
              unplaced={data.unplaced}
              slots={data.slots}
              slot={data.slot}
              editable={writer}
              initialView={view === 'list' ? 'list' : 'focus'}
            />
          )}
        </>
      )}
    </div>
  )
}
