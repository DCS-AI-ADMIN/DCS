import Link from 'next/link'
import { Lock, Thermometer } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CheckInDialog } from '@/components/fridge/check-in-dialog'
import { DateBar } from '@/components/fridge/date-bar'
import { FridgeSheet } from '@/components/fridge/fridge-sheet'
import { OpenDayPanel } from '@/components/fridge/open-day-panel'
import { canWrite, requireUser } from '@/lib/auth'
import { ISO_DATE_RE } from '@/lib/dates'
import { loadFridgeSheet, resolveDefaultDate } from '@/lib/fridge'
import { getYardOrNotFound } from '@/lib/yard'

export const metadata = { title: '內部雪櫃表｜港龍貨櫃' }

export default async function FridgePage({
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

  const data = await loadFridgeSheet(yard.code, date)
  const writer = canWrite(role)
  const editable = writer && data.sheet?.status === 'open'
  const onSite = data.rows.filter((r) => r.exit_date !== date).length
  const exitedToday = data.rows.length - onSite
  const newToday = data.rows.filter((r) => r.isNewToday).length

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">{yard.name}</p>
          <h1 className="flex items-center gap-3 text-2xl font-bold">
            內部雪櫃表
            {data.sheet?.status === 'closed' && <Badge variant="secondary">已埋數</Badge>}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <DateBar yard={yard.code} date={date} basePath="fridge" />
          {data.sheet && data.slots.length > 0 && (
            <Button variant="outline" nativeButton={false} render={<Link href={`/${yard.code}/readings?date=${date}`} />}>
              <Thermometer className="size-4" aria-hidden="true" />
              抄溫模式
            </Button>
          )}
          {data.sheet && (
            <Button variant="outline" nativeButton={false} render={<Link href={`/${yard.code}/closing?date=${date}`} />}>
              <Lock className="size-4" aria-hidden="true" />
              {data.sheet.status === 'closed' ? '客戶雪櫃表' : '埋數'}
            </Button>
          )}
          {editable && <CheckInDialog yard={yard.code} date={date} customers={data.customers} />}
        </div>
      </header>

      {!data.sheet ? (
        <OpenDayPanel yard={yard.code} date={date} lastDate={data.lastDate} canOpen={data.canOpen} canEdit={writer} />
      ) : (
        <>
          <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
            <Stat label="上日在場" value={data.sheet.opening_fridge_count} />
            <Stat label="今日入場" value={newToday} />
            <Stat label="今日離場" value={exitedToday} />
            <Stat label="現時在場" value={onSite} strong />
          </dl>
          <FridgeSheet yard={yard.code} date={date} rows={data.rows} slots={data.slots} editable={editable} />
          {!writer && <p className="text-sm text-muted-foreground">你嘅帳戶只可以睇。</p>}
        </>
      )}
    </div>
  )
}

function Stat({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? 'font-mono text-lg font-bold tabular-nums' : 'font-mono font-semibold tabular-nums'}>{value}</dd>
    </div>
  )
}
