'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { ChevronDown, ChevronUp, Delete, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { placeContainer, removePosition } from '@/app/(app)/[yard]/routes/actions'
import type { Bay, LiveContainer, RoutePosition } from '@/lib/routes'
import { cn } from '@/lib/utils'

type Slot = { bay: string; row: number; tier: number; key: string }

const digitsOf = (s: string) => s.replace(/\D/g, '')
const slotLabel = (s: Slot) => `${s.bay} · ${s.row}行 · ${s.tier}樓`

function buildSlots(bays: Bay[]): Slot[] {
  return bays.flatMap((b) =>
    Array.from({ length: b.rowCount }, (_, i) => b.rowCount - i).flatMap((row) => {
      const top = row === 1 ? Math.min(b.firstRowMaxTier, b.maxTier) : b.maxTier
      return Array.from({ length: top }, (_, t) => ({
        bay: b.code,
        row,
        tier: t + 1,
        key: `${b.code}|${row}|${t + 1}`,
      }))
    }),
  )
}

export function QuickEntry({
  yard,
  date,
  bays,
  positions,
  unplaced,
}: {
  yard: string
  date: string
  bays: Bay[]
  positions: RoutePosition[]
  unplaced: LiveContainer[]
}) {
  const slots = useMemo(() => buildSlots(bays), [bays])
  const byCell = useMemo(() => new Map(positions.map((p) => [`${p.bay}|${p.row}|${p.tier}`, p])), [positions])
  const [active, setActive] = useState(() => Math.max(0, slots.findIndex((s) => !byCell.has(s.key))))
  const [query, setQuery] = useState('')
  const [pending, startTransition] = useTransition()
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const refocus = useRef(false)

  useEffect(() => {
    if (!pending && refocus.current) {
      refocus.current = false
      inputRef.current?.focus()
    }
  }, [pending])

  const slot = slots[Math.min(active, slots.length - 1)]
  const current = slot ? byCell.get(slot.key) : undefined
  const matches = query ? unplaced.filter((c) => digitsOf(c.containerNo).includes(query)) : []

  function goTo(index: number) {
    if (index < 0 || index >= slots.length) return
    setActive(index)
    setQuery('')
    requestAnimationFrame(() => {
      listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: 'nearest' })
    })
  }

  function nextGroup(sameBay: boolean) {
    if (!slot) return
    const i = slots.findIndex(
      (s, idx) => idx > active && (s.bay !== slot.bay || (sameBay && s.row !== slot.row)),
    )
    if (i < 0) toast.info(sameBay ? '已經係最後一行' : '已經係最後一個底')
    else goTo(i)
  }

  function commit(c: LiveContainer) {
    if (!slot) return
    const target = slot
    const index = active
    refocus.current = true
    startTransition(async () => {
      const res = await placeContainer({
        yard,
        date,
        bay: target.bay,
        row: target.row,
        tier: target.tier,
        logId: c.id,
        replaceId: current?.id,
      })
      if (res.error) {
        toast.error(res.error)
        return
      }
      toast.success(`${c.containerNo} → ${slotLabel(target)}`)
      goTo(Math.min(index + 1, slots.length - 1))
    })
  }

  function updateQuery(value: string) {
    if (pending) return
    const q = digitsOf(value).slice(0, 11)
    setQuery(q)
    const found = q ? unplaced.filter((c) => digitsOf(c.containerNo).includes(q)) : []
    if (found.length === 1) commit(found[0])
  }

  function removeAt(pos: RoutePosition | undefined) {
    if (!pos || pending) return
    startTransition(async () => {
      const res = await removePosition(yard, pos.id)
      if (res.error) toast.error(res.error)
      else toast.success(`${pos.containerNo} ${res.ok}`)
    })
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    const actions: Record<string, () => void> = {
      Enter: () => goTo(active + 1),
      ArrowDown: () => goTo(active + 1),
      ArrowUp: () => goTo(active - 1),
      '+': () => nextGroup(true),
      '-': () => nextGroup(false),
    }
    const run = actions[e.key]
    if (run) {
      e.preventDefault()
      run()
    }
  }

  if (slots.length === 0) return null

  const indexOf = new Map(slots.map((s, i) => [s.key, i]))

  return (
    <section aria-label="快速錄入" className="flex flex-col gap-4 rounded-md border bg-card p-4 lg:flex-row">
      <div className="flex flex-col gap-3 lg:w-72 lg:shrink-0">
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">而家錄入</p>
          <p className="font-mono text-lg font-semibold" aria-live="polite">
            {slotLabel(slot)}
          </p>
          <p className="text-sm text-muted-foreground">
            {current ? `已有 ${current.containerNo}，輸入新櫃號會修改` : '空位'}
          </p>
        </div>

        <label htmlFor="quick-query" className="sr-only">
          輸入部分櫃號數字
        </label>
        <input
          id="quick-query"
          ref={inputRef}
          inputMode="none"
          autoComplete="off"
          value={query}
          onChange={(e) => updateQuery(e.target.value)}
          onKeyDown={onKeyDown}
          disabled={pending}
          placeholder="輸入部分櫃號"
          className="h-12 rounded-md border border-input bg-background px-3 font-mono text-xl tracking-widest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
        />

        <div className="grid grid-cols-3 gap-2" role="group" aria-label="數字鍵盤">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <Button
              key={d}
              variant="secondary"
              className="h-12 font-mono text-lg"
              disabled={pending}
              onClick={() => updateQuery(query + d)}
            >
              {d}
            </Button>
          ))}
          <Button variant="outline" className="h-12" disabled={pending || !query} onClick={() => setQuery('')}>
            清除
          </Button>
          <Button
            variant="secondary"
            className="h-12 font-mono text-lg"
            disabled={pending}
            onClick={() => updateQuery(query + '0')}
          >
            0
          </Button>
          <Button
            variant="outline"
            className="h-12"
            disabled={pending || !query}
            onClick={() => setQuery(query.slice(0, -1))}
            aria-label="刪除一個數字"
          >
            <Delete className="size-5" aria-hidden="true" />
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" disabled={pending || active === 0} onClick={() => goTo(active - 1)}>
            <ChevronUp className="size-4" aria-hidden="true" />
            上一格
          </Button>
          <Button variant="outline" disabled={pending || active >= slots.length - 1} onClick={() => goTo(active + 1)}>
            <ChevronDown className="size-4" aria-hidden="true" />
            下一格
          </Button>
          <Button disabled={pending} onClick={() => nextGroup(true)}>
            下一行
            <kbd className="rounded-sm bg-primary-foreground/20 px-1 font-mono text-xs">+</kbd>
          </Button>
          <Button disabled={pending} onClick={() => nextGroup(false)}>
            下一底
            <kbd className="rounded-sm bg-primary-foreground/20 px-1 font-mono text-xs">-</kbd>
          </Button>
        </div>

        <div className="min-h-6 text-sm" aria-live="polite">
          {pending ? (
            <span className="text-muted-foreground">錄入緊…</span>
          ) : query && matches.length === 0 ? (
            <span className="text-destructive">冇未擺位嘅櫃符合 {query}</span>
          ) : matches.length > 1 ? (
            <div className="flex flex-col gap-1">
              <span className="text-muted-foreground">{matches.length} 隻符合，再輸入或直接揀：</span>
              <div className="flex flex-wrap gap-1">
                {matches.slice(0, 6).map((c) => (
                  <Button key={c.id} size="sm" variant="outline" className="font-mono" onClick={() => commit(c)}>
                    {c.containerNo}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <span className="text-muted-foreground">剩返 1 隻符合就會自動錄入</span>
          )}
        </div>

        {current && (
          <Button variant="ghost" className="text-destructive" disabled={pending} onClick={() => removeAt(current)}>
            <X className="size-4" aria-hidden="true" />
            移走 {current.containerNo}
          </Button>
        )}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {'鍵盤：Enter / ↓ 下一格，↑ 上一格，+ 下一行，- 下一底'}
        </p>
      </div>

      <div ref={listRef} className="flex max-h-96 flex-1 flex-col gap-3 overflow-y-auto lg:max-h-[36rem]">
        {bays.map((bay) => {
          const rows = [...new Set(slots.filter((s) => s.bay === bay.code).map((s) => s.row))]
          return (
            <div key={bay.code} className="flex flex-col gap-2">
              <h3 className="sticky top-0 z-10 bg-card py-1 font-mono text-sm font-semibold">{bay.code} 底</h3>
              {rows.map((row) => (
                <div key={row} role="group" aria-label={`${bay.code} 第 ${row} 行`} className="flex flex-col rounded-md border">
                  <p className="border-b bg-muted/50 px-3 py-1 text-xs text-muted-foreground">{row} 行</p>
                  <ol className="flex flex-col">
                    {slots
                      .filter((s) => s.bay === bay.code && s.row === row)
                      .map((s) => {
                        const i = indexOf.get(s.key) ?? 0
                        const pos = byCell.get(s.key)
                        const isActive = i === active
                        return (
                          <li
                            key={s.key}
                            className={cn(
                              'flex items-center border-b last:border-b-0',
                              isActive && 'bg-primary/10 ring-2 ring-inset ring-primary',
                            )}
                          >
                            <button
                              type="button"
                              data-index={i}
                              onClick={() => goTo(i)}
                              aria-current={isActive ? 'true' : undefined}
                              className="flex min-w-0 flex-1 items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted/50"
                            >
                              <span className="w-10 shrink-0 text-muted-foreground">{s.tier}樓</span>
                              {pos ? (
                                <span className="flex min-w-0 flex-1 items-baseline gap-2">
                                  <span className="font-mono font-semibold">{pos.containerNo}</span>
                                  <span className="truncate text-xs text-muted-foreground">{pos.customer}</span>
                                </span>
                              ) : (
                                <span className="flex-1 text-muted-foreground">—</span>
                              )}
                              {pos && <span className="text-xs text-muted-foreground">#{pos.sequence}</span>}
                            </button>
                            {pos && (
                              <button
                                type="button"
                                onClick={() => removeAt(pos)}
                                disabled={pending}
                                aria-label={`移走 ${pos.containerNo}`}
                                className="flex size-9 shrink-0 items-center justify-center text-destructive hover:bg-destructive/10 disabled:opacity-50"
                              >
                                <X className="size-4" aria-hidden="true" />
                              </button>
                            )}
                          </li>
                        )
                      })}
                  </ol>
                </div>
              ))}
            </div>
          )
        })}
      </div>
    </section>
  )
}
