'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { addDays, fmtDate, fmtWeekday } from '@/lib/dates'

export function DateBar({ yard, date, basePath }: { yard: string; date: string; basePath: string }) {
  const router = useRouter()
  const href = (d: string) => `/${yard}/${basePath}?date=${d}`

  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="icon" nativeButton={false} render={<Link href={href(addDays(date, -1))} />} aria-label="上一日">
        <ChevronLeft className="size-4" aria-hidden="true" />
      </Button>
      <label className="flex items-center gap-2 rounded-md border bg-card px-3 py-1.5">
        <span className="sr-only">選擇日期</span>
        <span className="font-mono text-sm font-semibold tabular-nums">{fmtDate(date)}</span>
        <span className="text-sm text-muted-foreground">{fmtWeekday(date)}</span>
        <input
          type="date"
          value={date}
          onChange={(e) => e.target.value && router.push(href(e.target.value))}
          className="w-6 cursor-pointer bg-transparent text-transparent [color-scheme:light]"
          aria-label="選擇日期"
        />
      </label>
      <Button variant="outline" size="icon" nativeButton={false} render={<Link href={href(addDays(date, 1))} />} aria-label="下一日">
        <ChevronRight className="size-4" aria-hidden="true" />
      </Button>
    </div>
  )
}
