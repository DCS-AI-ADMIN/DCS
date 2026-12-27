import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { fmtDate } from '@/lib/dates'

export function PreviousDayOpenNotice({
  yard,
  date,
  earlierDate,
}: {
  yard: string
  date: string
  earlierDate: string
}) {
  return (
    <div className="flex flex-col gap-3 rounded-md border border-destructive/40 bg-card p-5">
      <p className="text-sm">
        {fmtDate(earlierDate)} 未埋數，唔可以改 {fmtDate(date)} 嘅雪櫃表或油表。請先埋上一日。
      </p>
      <div>
        <Button nativeButton={false} render={<Link href={`/${yard}/closing?date=${earlierDate}`} />}>
          去埋 {fmtDate(earlierDate)}
        </Button>
      </div>
    </div>
  )
}
