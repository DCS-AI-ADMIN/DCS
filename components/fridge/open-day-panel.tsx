'use client'

import Link from 'next/link'
import { useTransition } from 'react'
import { toast } from 'sonner'
import { CalendarPlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { openDay } from '@/app/(app)/[yard]/fridge/actions'
import { addDays, fmtDate } from '@/lib/dates'

export function OpenDayPanel({
  yard,
  date,
  lastDate,
  lastStatus,
  canOpen,
  canEdit,
}: {
  yard: string
  date: string
  lastDate: string | null
  lastStatus?: 'open' | 'closed' | null
  canOpen: boolean
  canEdit: boolean
}) {
  const [pending, start] = useTransition()

  const nextOpenable = lastDate ? addDays(lastDate, 1) : null
  const blockedByOpen = Boolean(lastDate && lastStatus === 'open' && date === nextOpenable)

  return (
    <div className="flex flex-col items-center gap-4 rounded-lg border border-dashed bg-card px-6 py-12 text-center">
      <CalendarPlus className="size-8 text-muted-foreground" aria-hidden="true" />
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-bold">{fmtDate(date)} 未開日</h2>
        <p className="text-sm leading-relaxed text-muted-foreground text-pretty">
          {blockedByOpen
            ? `上一日（${fmtDate(lastDate!)}）未埋數，唔可以開雪櫃表或油表。`
            : canOpen
              ? lastDate
                ? `上一日（${fmtDate(lastDate)}）仲在場嘅櫃會自動帶入，並建立當日嘅抄溫時段。`
                : '呢個係呢個場嘅第一日，開日之後就可以入場同抄溫。'
              : nextOpenable
                ? `日子要逐日開。下一個可以開嘅日子係 ${fmtDate(nextOpenable)}。`
                : '唔可以開未來日子。'}
        </p>
      </div>
      {blockedByOpen ? (
        <Button nativeButton={false} render={<Link href={`/${yard}/closing?date=${lastDate}`} />}>
          去埋 {fmtDate(lastDate!)}
        </Button>
      ) : canOpen && canEdit ? (
        <Button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await openDay(yard, date)
              if (res.error) toast.error(res.error)
              else toast.success(`${fmtDate(date)} 已開日`)
            })
          }
        >
          {pending ? '開日中…' : `開 ${fmtDate(date)}`}
        </Button>
      ) : (
        nextOpenable &&
        !canOpen && (
          <Button variant="outline" nativeButton={false} render={<Link href={`/${yard}/fridge?date=${nextOpenable}`} />}>
            去 {fmtDate(nextOpenable)}
          </Button>
        )
      )}
      {canOpen && !canEdit && <p className="text-sm text-muted-foreground">你嘅帳戶只可以睇，唔可以開日。</p>}
    </div>
  )
}
