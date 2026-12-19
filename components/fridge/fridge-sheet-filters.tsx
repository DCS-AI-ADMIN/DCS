'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { ListOrdered, Search } from 'lucide-react'
import { FridgeSheet } from '@/components/fridge/fridge-sheet'
import { Input } from '@/components/ui/input'
import { useHashScroll } from '@/components/routes/use-hash-scroll'
import { cn } from '@/lib/utils'
import { rowHasMissing } from '@/lib/fridge-eligibility'
import type { FridgeRow, SheetSlot } from '@/lib/fridge-types'

type FilterKey = 'all' | 'missing' | 'bk' | 'new' | 'exited' | 'long_run' | 'broken' | 'po'
type SortKey = 'entry' | 'company'

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'missing', label: '未抄' },
  { key: 'bk', label: 'BK' },
  { key: 'new', label: '今日入場' },
  { key: 'exited', label: '今日離場' },
  { key: 'long_run', label: '長打' },
  { key: 'broken', label: '壞櫃' },
  { key: 'po', label: '未填 PO' },
]

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'entry', label: '入場時間' },
  { key: 'company', label: '公司名' },
]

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
  const pathname = usePathname()
  const router = useRouter()
  // Start empty so SSR/hydration match; apply ?q= after mount.
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<FilterKey>('all')
  const [sort, setSort] = useState<SortKey>('entry')

  useHashScroll({ block: 'center' })

  useEffect(() => {
    setQuery(searchParams.get('q') ?? '')
    const raw = searchParams.get('filter')
    if (raw && FILTERS.some((f) => f.key === raw)) setFilter(raw as FilterKey)
    const sortRaw = searchParams.get('sort')
    if (sortRaw && SORTS.some((s) => s.key === sortRaw)) setSort(sortRaw as SortKey)
  }, [searchParams])

  useEffect(() => {
    const handle = window.setTimeout(() => {
      const params = new URLSearchParams(searchParams.toString())
      const trimmed = query.trim()
      if (trimmed) params.set('q', trimmed)
      else params.delete('q')
      if (filter !== 'all') params.set('filter', filter)
      else params.delete('filter')
      if (sort !== 'entry') params.set('sort', sort)
      else params.delete('sort')
      const next = params.toString()
      const current = searchParams.toString()
      if (next === current) return
      router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false })
    }, 250)
    return () => window.clearTimeout(handle)
  }, [query, filter, sort, pathname, router, searchParams])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    const list = rows.filter((row) => {
      if (filter === 'new' && !row.isNewToday) return false
      if (filter === 'exited' && row.exit_date !== date) return false
      if (filter === 'bk' && !row.bk_remind_at) return false
      if (filter === 'missing' && !rowHasMissing(row, slots, date)) return false
      if (filter === 'long_run' && !row.long_run) return false
      if (filter === 'broken' && !row.broken) return false
      if (filter === 'po' && !(row.po_required && !(row.po ?? '').trim())) return false
      if (!q) return true
      return (
        row.container_no.toLowerCase().includes(q) ||
        row.customer_name.toLowerCase().includes(q) ||
        (row.po ?? '').toLowerCase().includes(q)
      )
    })
    return [...list].sort((a, b) => {
      if (sort === 'company') {
        const byName = a.customer_name.localeCompare(b.customer_name, 'zh-HK')
        if (byName) return byName
        return a.entry_at.localeCompare(b.entry_at)
      }
      // entry: keep 今日入場 block after older rows when filtering all; otherwise pure entry time
      if (filter === 'all' && !q) {
        if (a.isNewToday !== b.isNewToday) return a.isNewToday ? 1 : -1
      }
      const byEntry = a.entry_at.localeCompare(b.entry_at)
      if (byEntry) return byEntry
      return a.container_no.localeCompare(b.container_no)
    })
  }, [rows, slots, query, filter, sort, date])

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
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="篩選">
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
          <span className="mx-1 hidden h-5 w-px bg-border sm:inline-block" aria-hidden="true" />
          <span className="text-xs text-muted-foreground">排序</span>
          {SORTS.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSort(s.key)}
              className={cn(
                'rounded-md border px-3 py-1.5 text-sm',
                sort === s.key ? 'bg-secondary text-secondary-foreground' : 'bg-background hover:bg-muted',
              )}
              aria-pressed={sort === s.key}
            >
              {s.label}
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
