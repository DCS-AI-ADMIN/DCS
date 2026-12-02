'use client'

import { useState } from 'react'
import { ChevronDown, MoreHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { EarlyCloseDialog } from '@/components/fridge/early-close-dialog'
import { FloatingDataButton } from '@/components/fridge/floating-data-button'
import { HolidayToggle } from '@/components/fridge/holiday-toggle'
import type { FridgeRow, SheetSlot } from '@/lib/fridge-types'
import { cn } from '@/lib/utils'

export function FridgeMoreMenu({
  yard,
  date,
  rows,
  slots,
  isHoliday,
  businessClosed,
  earlyCloseAt,
  earlyCloseReason,
}: {
  yard: string
  date: string
  rows: FridgeRow[]
  slots: SheetSlot[]
  isHoliday: boolean
  businessClosed: boolean
  earlyCloseAt: string | null
  earlyCloseReason: string | null
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="更多操作" />}>
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="flex min-w-52 flex-col gap-2 p-2">
        <FloatingDataButton yard={yard} date={date} rows={rows} slots={slots} />
        <HolidayToggle yard={yard} date={date} holiday={isHoliday} />
        {!businessClosed && (
          <EarlyCloseDialog yard={yard} date={date} closeAt={earlyCloseAt} reason={earlyCloseReason} />
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function FridgeStatsSummary({
  opening,
  newToday,
  exitedToday,
  bkToday,
  onSite,
}: {
  opening: number
  newToday: number
  exitedToday: number
  bkToday: number
  onSite: number
}) {
  const [open, setOpen] = useState(false)

  return (
    <div className="flex flex-col gap-2">
      <button
        type="button"
        className="flex w-fit flex-wrap items-center gap-2 text-sm"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>
          現時在場 <span className="font-mono text-base font-bold tabular-nums">{onSite}</span>
          <span className="text-muted-foreground">
            {' '}
            · 今日入場 {newToday} · 離場 {exitedToday}
            {bkToday > 0 ? ` · BK ${bkToday}` : ''}
          </span>
        </span>
        <ChevronDown
          className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')}
          aria-hidden="true"
        />
      </button>
      {open && (
        <dl className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
          <Stat label="上日在場" value={opening} />
          <Stat label="今日入場" value={newToday} />
          <Stat label="今日離場" value={exitedToday} />
          <Stat label="今日 BK" value={bkToday} />
          <Stat label="現時在場" value={onSite} strong />
        </dl>
      )}
    </div>
  )
}

function Stat({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={strong ? 'font-mono text-lg font-bold tabular-nums' : 'font-mono font-semibold tabular-nums'}>
        {value}
      </dd>
    </div>
  )
}
