import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ReadingSession } from '@/components/readings/reading-session'
import { type ReadingItem } from '@/components/readings/reading-list'
import { canWrite, requireUser } from '@/lib/auth'
import { fmtDate, fmtTime, fmtWeekday, ISO_DATE_RE, slotKey } from '@/lib/dates'
import { loadFridgeSheet, paramToSlot, slotToParam } from '@/lib/fridge'
import { getYardOrNotFound } from '@/lib/yard'
import { cn } from '@/lib/utils'

export const metadata = { title: '抄溫度｜港龍貨櫃' }

export default async function ReadingModePage({
  params,
}: {
  params: Promise<{ yard: string; date: string; slot: string }>
}) {
  const { role } = await requireUser()
  const yard = await getYardOrNotFound(params)
  const { date, slot: slotParam } = await params
  const slot = paramToSlot(slotParam)
  if (!ISO_DATE_RE.test(date) || !slot) notFound()

  const data = await loadFridgeSheet(yard.code, date)
  const backHref = `/${yard.code}/fridge?date=${date}`

  if (!data.sheet) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink href={backHref} />
        <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          {fmtDate(date)} 未開日，請先喺雪櫃表開日。
        </p>
      </div>
    )
  }

  const current = data.slots.find((s) => slotKey(s.slot_time) === slot)
  if (!current) notFound()

  const editable = canWrite(role) && data.sheet.status === 'open'

  const present = data.rows.filter((r) => {
    if (r.isNewToday && fmtTime(r.entry_at) > slot) return false
    if (r.exit_date === date && r.exit_at && fmtTime(r.exit_at) < slot) return false
    return true
  })
  const absent = data.rows.length - present.length

  const items: ReadingItem[] = present.map((r) => ({
    id: r.id,
    containerNo: r.container_no,
    customerName: r.customer_name,
    setPoint: r.set_point,
    initial: r.readings[slot],
    longRun: r.long_run,
    broken: r.broken,
    remark: r.remark || undefined,
  }))

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <BackLink href={backHref} />
        {data.sheet.status === 'closed' && <Badge variant="secondary">已埋數</Badge>}
      </div>

      <header className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">
          {yard.name}・{fmtDate(date)} {fmtWeekday(date)}
        </p>
        <h1 className="text-2xl font-bold">抄溫度</h1>
      </header>

      <nav aria-label="抄溫時段" className="-mx-4 overflow-x-auto px-4">
        <ul className="flex gap-2">
          {data.slots.map((s) => {
            const active = slotKey(s.slot_time) === slot
            return (
              <li key={s.slot_time}>
                <Link
                  href={`/${yard.code}/readings/${date}/${slotToParam(s.slot_time)}`}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-10 min-w-16 items-center justify-center rounded-md border px-3 font-mono text-sm font-semibold tabular-nums transition-colors',
                    active ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
                  )}
                >
                  {s.forced_label ?? s.label}
                </Link>
              </li>
            )
          })}
        </ul>
      </nav>

      {current.forced_label && (
        <p className="rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground">
          呢個時段已設定為「{current.forced_label}」。
        </p>
      )}

      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed bg-card p-8 text-center text-sm text-muted-foreground">
          呢個時段冇雪櫃在場。
        </p>
      ) : (
        <ReadingSession key={`${date}-${slot}`} date={date} slot={slot} items={items} editable={editable} />
      )}

      {absent > 0 && (
        <p className="text-center text-xs text-muted-foreground">另有 {absent} 隻櫃喺呢個時段唔在場（未入場或已離場）。</p>
      )}
      {!editable && data.sheet.status === 'open' && (
        <p className="text-center text-sm text-muted-foreground">你嘅帳戶只可以睇。</p>
      )}
    </div>
  )
}

function BackLink({ href }: { href: string }) {
  return (
    <Button variant="ghost" size="sm" className="-ml-2 self-start" nativeButton={false} render={<Link href={href} />}>
      <ArrowLeft className="size-4" aria-hidden="true" />
      返回雪櫃表
    </Button>
  )
}
