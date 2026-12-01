'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { ListOrdered, Search } from 'lucide-react'
import { FridgeSheet } from '@/components/fridge/fridge-sheet'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import type { FridgeRow, SheetSlot } from '@/lib/fridge-types'
import { slotKey } from '@/lib/dates'

type FilterKey = 'all' | 'missing' | 'bk' | 'new'

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'missing', label: '未抄' },
  { key: 'bk', label: 'BK' },
  { key: 'new', label: '今日入場' },
]

function rowHasMissing(row: FridgeRow, slots: SheetSlot[]) {
  if (row.exit_date || row.exit_at) return false
  return slots.some((s) => {
    if (s.forced_label) return false
    const key = slotKey(s.slot_time)
    const reading = row.readings[key]
    return !(reading && (reading.value !== null || reading.status !== 'normal' || reading.confirmed))
  })
}

export function FridgeSheetWithFilters({
  yard,
  date,
  rows,
  slots,
  editable,
}: {
  yard: string
  date: string
  rows: FridgeRow[]
  slots: SheetSlot[]
  editable: boolean
}) {
  const searchParams = useSearchParams()
  // Start empty so SSR/hydration match; apply ?q= after mount.
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterKey>('all')

  useEffect(() => {
    setQuery(searchParams.get('q') ?? '')
  }, [searchParams])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rows.filter((row) => {
      if (filter === 'new' && !row.isNewToday) return false
      if (filter === 'bk' && !row.bk_remind_at) return false
      if (filter === 'missing' && !rowHasMissing(row, slots)) return false
      if (!q) return true
      return (
        row.container_no.toLowerCase().includes(q) ||
        row.customer_name.toLowerCase().includes(q) ||
        (row.po ?? '').toLowerCase().includes(q)
      )
    })
  }, [rows, slots, query, filter])

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜尋櫃號／客戶／P.O"
            className="h-10 pl-9"
            aria-label="搜尋雪櫃表"
          />
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="篩選">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilter(f.key)}
              className={cn(
                'rounded-md border px-3 py-1.5 text-sm',
                filter === f.key ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-muted',
              )}
              aria-pressed={filter === f.key}
            >
              {f.label}
            </button>
          ))}
          <Link
            href={`/${yard}/readings?date=${date}`}
            className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-sm hover:bg-muted"
          >
            <ListOrdered className="size-3.5" aria-hidden="true" />
            巡抄
          </Link>
        </div>
      </div>
      {(query.trim() || filter !== 'all') && (
        <p className="text-xs text-muted-foreground">
          顯示 {filtered.length}／{rows.length} 隻
        </p>
      )}
      <FridgeSheet yard={yard} date={date} rows={filtered} slots={slots} editable={editable} />
    </div>
  )
}
