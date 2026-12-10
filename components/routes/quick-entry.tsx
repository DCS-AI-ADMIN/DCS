'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { ChevronDown, ChevronUp, Delete, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { placeContainer, removePosition } from '@/app/(app)/[yard]/routes/actions'
import { ClearAreaButton } from '@/components/routes/clear-area-button'
import type { Bay, LiveContainer, RoutePosition } from '@/lib/routes'
import { cn } from '@/lib/utils'

type Slot = { bay: string; row: number; tier: number; key: string }

type Candidate = {
  id: string
  containerNo: string
  customer: string
  at: { positionId: string; bay: string; row: number; tier: number } | null
}

const digitsOf = (s: string) => s.replace(/\D/g, '')
const slotLabel = (s: Slot) => `${s.bay} · ${s.row}行 · ${s.tier}樓`
const placedLabel = (at: NonNullable<Candidate['at']>) => `${at.bay}·${at.row}行·${at.tier}樓`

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

function filterSlots(all: Slot[], bay: string | null, row: number | null) {
  return all.filter((s) => (bay == null || s.bay === bay) && (row == null || s.row === row))
}

function firstIndex(slots: Slot[], byCell: Map<string, RoutePosition>, rowFocused: boolean) {
  if (slots.length === 0) return 0
  if (rowFocused) return 0
  const empty = slots.findIndex((s) => !byCell.has(s.key))
  return empty < 0 ? 0 : empty
}

/** Scroll a row inside the popup list only. scrollIntoView would also scroll the page and the keypad. */
/** Phone browser chrome can cover a 100dvh popup. Pin it to the visible viewport. */
function fitEntryPopup() {
  const popup = document.querySelector('[data-slot="dialog-content"]')
  if (!(popup instanceof HTMLElement)) return
  const narrow = window.matchMedia('(max-width: 639px)').matches
  if (!narrow) {
    popup.style.top = ''
    popup.style.height = ''
    popup.style.maxHeight = ''
    return
  }
  const viewport = window.visualViewport
  const top = viewport?.offsetTop ?? 0
  const height = Math.round(viewport?.height ?? window.innerHeight)
  popup.style.top = `${top}px`
  popup.style.height = `${height}px`
  popup.style.maxHeight = `${height}px`
}

function scrollChipIntoStrip(root: HTMLElement | null, selector: string) {
  if (!root) return
  const el = root.querySelector(selector)
  if (!(el instanceof HTMLElement)) return
  const rootRect = root.getBoundingClientRect()
  const elRect = el.getBoundingClientRect()
  const pad = 8
  if (elRect.left < rootRect.left + pad) root.scrollLeft -= rootRect.left + pad - elRect.left
  else if (elRect.right > rootRect.right - pad) root.scrollLeft += elRect.right - (rootRect.right - pad)
}

function scrollRowInList(root: HTMLElement, index: number) {
  const el = root.querySelector(`[data-index="${index}"]`)
  if (!(el instanceof HTMLElement)) return
  const rootRect = root.getBoundingClientRect()
  const elRect = el.getBoundingClientRect()
  const pad = 8
  if (elRect.top < rootRect.top + pad) root.scrollTop -= rootRect.top + pad - elRect.top
  else if (elRect.bottom > rootRect.bottom - pad) root.scrollTop += elRect.bottom - (rootRect.bottom - pad)
}

const POPUP =
  'top-0 left-0 flex h-dvh max-h-dvh w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none p-0 sm:top-1/2 sm:left-1/2 sm:h-[min(900px,100dvh)] sm:max-h-[min(900px,100dvh)] sm:w-[min(960px,calc(100%-2rem))] sm:max-w-[min(960px,calc(100%-2rem))] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl'

export function QuickEntry({
  yard,
  date,
  bays,
  positions,
  unplaced,
  open,
  onOpenChange,
  bay,
  row,
  onScope,
}: {
  yard: string
  date: string
  bays: Bay[]
  positions: RoutePosition[]
  unplaced: LiveContainer[]
  open: boolean
  onOpenChange: (open: boolean) => void
  bay: string | null
  row: number | null
  onScope: (bay: string | null, row: number | null) => void
}) {
  const allSlots = useMemo(() => buildSlots(bays), [bays])
  const slots = useMemo(() => filterSlots(allSlots, bay, row), [allSlots, bay, row])
  const byCell = useMemo(() => new Map(positions.map((p) => [`${p.bay}|${p.row}|${p.tier}`, p])), [positions])
  const positionsRef = useRef(positions)
  positionsRef.current = positions
  const [active, setActive] = useState(0)
  const [query, setQuery] = useState('')
  const [pending, startTransition] = useTransition()
  const listRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const refocus = useRef(false)
  const allSlotsRef = useRef(allSlots)
  allSlotsRef.current = allSlots
  const pendingKey = useRef<string | null>(null)
  const bayStripRef = useRef<HTMLDivElement>(null)
  const rowStripRef = useRef<HTMLDivElement>(null)
  const scopeKey = `${bay ?? ''}|${row ?? ''}`

  const candidates = useMemo<Candidate[]>(() => {
    const placedIds = new Set(positions.map((p) => p.logId))
    return [
      ...unplaced
        .filter((c) => !placedIds.has(c.id))
        .map((c) => ({ id: c.id, containerNo: c.containerNo, customer: c.customer, at: null })),
      ...positions.map((p) => ({
        id: p.logId,
        containerNo: p.containerNo,
        customer: p.customer,
        at: { positionId: p.id, bay: p.bay, row: p.row, tier: p.tier },
      })),
    ]
  }, [positions, unplaced])

  useEffect(() => {
    // Placement refreshes the page data. Only a bay/row change should move the cursor.
    const nextSlots = filterSlots(allSlotsRef.current, bay, row)
    const key = pendingKey.current
    pendingKey.current = null
    if (key) {
      const i = nextSlots.findIndex((s) => s.key === key)
      setActive(i >= 0 ? i : 0)
    } else {
      const map = new Map(positionsRef.current.map((p) => [`${p.bay}|${p.row}|${p.tier}`, p]))
      setActive(firstIndex(nextSlots, map, row != null))
    }
    setQuery('')
  }, [bay, row])

  useEffect(() => {
    if (!open) return
    const t = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 80)
    return () => window.clearTimeout(t)
  }, [open])

  useEffect(() => {
    if (!open) return
    fitEntryPopup()
    const frame = window.requestAnimationFrame(fitEntryPopup)
    const t = window.setTimeout(fitEntryPopup, 50)
    window.visualViewport?.addEventListener('resize', fitEntryPopup)
    window.visualViewport?.addEventListener('scroll', fitEntryPopup)
    window.addEventListener('resize', fitEntryPopup)
    return () => {
      window.cancelAnimationFrame(frame)
      window.clearTimeout(t)
      window.visualViewport?.removeEventListener('resize', fitEntryPopup)
      window.visualViewport?.removeEventListener('scroll', fitEntryPopup)
      window.removeEventListener('resize', fitEntryPopup)
    }
  }, [open])

  useEffect(() => {
    if (!pending && refocus.current) {
      refocus.current = false
      inputRef.current?.focus({ preventScroll: true })
    }
  }, [pending])

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => {
      if (listRef.current) scrollRowInList(listRef.current, active)
      scrollChipIntoStrip(bayStripRef.current, '[data-current-bay="true"]')
      scrollChipIntoStrip(rowStripRef.current, '[data-current-row="true"]')
    })
    return () => window.cancelAnimationFrame(frame)
  }, [active, open, scopeKey])

  const slot = slots[Math.min(active, Math.max(slots.length - 1, 0))]
  const current = slot ? byCell.get(slot.key) : undefined
  const matches = query ? candidates.filter((c) => digitsOf(c.containerNo).includes(query)) : []
  const bayCount = bay ? positions.filter((p) => p.bay === bay).length : 0
  const rowCount = bay && row ? positions.filter((p) => p.bay === bay && p.row === row).length : 0

  function goTo(index: number) {
    if (index < 0 || index >= slots.length) return
    setActive(index)
    setQuery('')
  }

  function stepGroup(toBay: boolean, forward: boolean) {
    if (!slot) return
    const from = allSlots.findIndex((s) => s.key === slot.key)
    if (from < 0) return
    const otherGroup = (s: (typeof allSlots)[number]) =>
      toBay ? s.bay !== slot.bay : s.bay !== slot.bay || s.row !== slot.row
    let target: (typeof allSlots)[number] | undefined
    if (forward) {
      target = allSlots.find((s, idx) => idx > from && otherGroup(s))
    } else {
      let i = from - 1
      while (i >= 0 && !otherGroup(allSlots[i])) i -= 1
      if (i >= 0) {
        const group = allSlots[i]
        while (i > 0) {
          const earlier = allSlots[i - 1]
          const same = toBay ? earlier.bay === group.bay : earlier.bay === group.bay && earlier.row === group.row
          if (!same) break
          i -= 1
        }
        target = allSlots[i]
      }
    }
    if (!target) {
      toast.info(
        toBay ? (forward ? '已經係最後一個底' : '已經係第一個底') : forward ? '已經係最後一行' : '已經係第一行',
      )
      return
    }
    const visible = (bay == null || bay === target.bay) && (row == null || row === target.row)
    if (visible) {
      const i = slots.findIndex((s) => s.key === target.key)
      if (i >= 0) {
        goTo(i)
        return
      }
    }
    pendingKey.current = target.key
    onScope(bay == null ? null : target.bay, row == null ? null : target.row)
  }

  function commit(c: Candidate) {
    if (!slot || pending) return
    if (current && c.at?.positionId === current.id) {
      setQuery('')
      toast.info(`${c.containerNo} 已經喺呢格`)
      return
    }
    const target = slot
    const index = active
    const occupant = current && current.logId !== c.id ? current : undefined
    refocus.current = true
    startTransition(async () => {
      const res = await placeContainer({
        yard,
        date,
        bay: target.bay,
        row: target.row,
        tier: target.tier,
        logId: c.id,
        replaceId: occupant?.id,
        fromId: c.at && c.at.positionId !== occupant?.id ? c.at.positionId : undefined,
      })
      if (res.error) {
        toast.error(res.error)
        return
      }
      const from = c.at ? placedLabel(c.at) : null
      let msg = from ? `${c.containerNo} 由 ${from} 搬去 ${slotLabel(target)}` : `${c.containerNo} → ${slotLabel(target)}`
      if (occupant) msg += `，${occupant.containerNo} 返咗未擺位`
      toast.success(msg)
      setActive(Math.min(index + 1, Math.max(slots.length - 1, 0)))
      setQuery('')
    })
  }

  function updateQuery(value: string) {
    if (pending) return
    const q = digitsOf(value).slice(0, 11)
    setQuery(q)
    const found = q ? candidates.filter((c) => digitsOf(c.containerNo).includes(q)) : []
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
      '+': () => stepGroup(false, true),
      '-': () => stepGroup(false, false),
    }
    const run = actions[e.key]
    if (run) {
      e.preventDefault()
      run()
    }
  }

  const indexOf = new Map(slots.map((s, i) => [s.key, i]))
  const hereBay = slot?.bay ?? bay
  const hereRow = slot?.row ?? row
  const rowBay = bays.find((b) => b.code === hereBay)
  const chip = (selected: boolean) =>
    cn(
      'shrink-0 rounded-md border px-2.5 py-1 text-xs font-medium',
      selected ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
    )

  return (
    <>
      <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-3 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium">錄入櫃號</p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            固定視窗逐格輸入，換格唔會彈上彈落。可只錄一個底或一行。
          </p>
        </div>
        <Button type="button" className="shrink-0" onClick={() => onOpenChange(true)}>
          開始錄入
        </Button>
      </div>

      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className={POPUP} showCloseButton>
          <DialogHeader className="shrink-0 gap-1 border-b px-3 py-2 pr-12 sm:px-4 sm:py-3">
            <DialogTitle>錄入櫃號</DialogTitle>
            <DialogDescription className="max-sm:hidden">鍵盤固定喺上面。下面張清單先會自己捲。</DialogDescription>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
            <div className="flex min-h-0 w-full flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-3 py-2 sm:gap-3 sm:p-4 lg:w-96 lg:flex-none lg:border-r lg:border-b-0">
              <div ref={bayStripRef} className="flex h-8 items-center gap-1 overflow-x-auto">
                <button type="button" className={chip(bay == null && hereBay == null)} onClick={() => onScope(null, null)}>
                  全部底
                </button>
                {bays.map((b) => (
                  <button
                    key={b.code}
                    type="button"
                    data-current-bay={b.code === hereBay ? 'true' : undefined}
                    aria-current={b.code === hereBay ? 'true' : undefined}
                    className={cn(chip(b.code === hereBay), 'font-mono')}
                    onClick={() => onScope(b.code, null)}
                  >
                    {b.code}
                  </button>
                ))}
              </div>
              <div ref={rowStripRef} className="flex h-8 items-center gap-1 overflow-x-auto">
                {rowBay ? (
                  <>
                    <button type="button" className={chip(hereRow == null)} onClick={() => onScope(rowBay.code, null)}>
                      成個底
                    </button>
                    {Array.from({ length: rowBay.rowCount }, (_, i) => rowBay.rowCount - i).map((r) => (
                      <button
                        key={r}
                        type="button"
                        data-current-row={r === hereRow ? 'true' : undefined}
                        aria-current={r === hereRow ? 'true' : undefined}
                        className={chip(r === hereRow)}
                        onClick={() => onScope(rowBay.code, r)}
                      >
                        {r}行
                      </button>
                    ))}
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">揀一個底之後，可以再收窄到一行。</span>
                )}
              </div>

              <div className="flex flex-col gap-1">
                <div className="flex h-7 items-center justify-between gap-2 overflow-hidden">
                  <p className="shrink-0 text-xs text-muted-foreground">而家錄入</p>
                  <span className="flex items-center gap-1">
                    {bay && (
                      <ClearAreaButton
                        inline
                        compact
                        yard={yard}
                        date={date}
                        bay={bay}
                        count={bayCount}
                        onCleared={() => {
                          setActive(0)
                          setQuery('')
                        }}
                      />
                    )}
                    {bay && row != null && (
                      <ClearAreaButton
                        inline
                        compact
                        yard={yard}
                        date={date}
                        bay={bay}
                        row={row}
                        count={rowCount}
                        onCleared={() => {
                          setActive(0)
                          setQuery('')
                        }}
                      />
                    )}
                  </span>
                </div>
                <p className="h-7 truncate font-mono text-lg leading-7 font-semibold" aria-live="polite">
                  {slot ? slotLabel(slot) : '呢個範圍冇位置'}
                </p>
                <p className="flex h-7 items-center gap-2 overflow-hidden text-xs whitespace-nowrap text-muted-foreground">
                  <span className="min-w-0 flex-1 truncate">
                    {current ? `已有 ${current.containerNo}，輸入新櫃號會換走` : '空位'}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className={cn('shrink-0 text-destructive', !current && 'invisible')}
                    disabled={pending || !current}
                    tabIndex={current ? 0 : -1}
                    onClick={() => current && removeAt(current)}
                  >
                    移走
                  </Button>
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
                disabled={pending || !slot}
                placeholder="輸入部分櫃號"
                className="h-12 shrink-0 rounded-md border border-input bg-background px-3 font-mono text-xl tracking-widest focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              />

              <div className="grid min-h-0 flex-1 grid-cols-3 grid-rows-4 gap-2" role="group" aria-label="數字鍵盤">
                {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
                  <Button
                    key={d}
                    variant="secondary"
                    className="h-full min-h-12 font-mono text-xl"
                    disabled={pending || !slot}
                    onClick={() => updateQuery(query + d)}
                  >
                    {d}
                  </Button>
                ))}
                <Button variant="outline" className="h-full min-h-12" disabled={pending || !query} onClick={() => setQuery('')}>
                  清除
                </Button>
                <Button
                  variant="secondary"
                  className="h-full min-h-12 font-mono text-xl"
                  disabled={pending || !slot}
                  onClick={() => updateQuery(query + '0')}
                >
                  0
                </Button>
                <Button
                  variant="outline"
                  className="h-full min-h-12"
                  disabled={pending || !query}
                  onClick={() => setQuery(query.slice(0, -1))}
                  aria-label="刪除一個數字"
                >
                  <Delete className="size-5" aria-hidden="true" />
                </Button>
              </div>

              <div
                className={cn('max-h-14 overflow-y-auto text-xs', !pending && !query && 'max-sm:hidden')}
                aria-live="polite"
              >
                {pending ? (
                  <span className="text-muted-foreground">錄入緊…</span>
                ) : query && matches.length === 0 ? (
                  <span className="text-destructive">冇櫃符合 {query}</span>
                ) : matches.length > 1 ? (
                  <div className="flex flex-col gap-1">
                    <span className="text-muted-foreground">{matches.length} 隻符合，再輸入或直接揀：</span>
                    <div className="flex flex-wrap gap-1">
                      {matches.slice(0, 8).map((c) => (
                        <Button key={c.id} size="sm" variant="outline" className="font-mono" onClick={() => commit(c)}>
                          {c.containerNo}
                          <span className="font-sans text-xs text-muted-foreground">{c.at ? placedLabel(c.at) : '未擺位'}</span>
                        </Button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <span className="text-muted-foreground max-sm:sr-only">
                    輸入櫃號數字。其他底嘅櫃都會搵到，並且搬過嚟。剩返 1 隻符合就會自動錄入。
                  </span>
                )}
              </div>

              <div className="sticky bottom-0 z-10 grid shrink-0 grid-cols-2 gap-2 bg-popover pt-1">
                <Button variant="outline" className="h-11" disabled={pending || active === 0} onClick={() => goTo(active - 1)}>
                  <ChevronUp className="size-4" aria-hidden="true" />
                  上一格
                </Button>
                <Button variant="outline" className="h-11" disabled={pending || active >= slots.length - 1} onClick={() => goTo(active + 1)}>
                  <ChevronDown className="size-4" aria-hidden="true" />
                  下一格
                </Button>
                <Button className="h-11 px-2" disabled={pending || !slot} onClick={() => stepGroup(false, false)}>
                  上一行
                  <kbd className="rounded-sm bg-primary-foreground/20 px-1 font-mono text-xs">-</kbd>
                </Button>
                <Button className="h-11 px-2" disabled={pending || !slot} onClick={() => stepGroup(false, true)}>
                  下一行
                  <kbd className="rounded-sm bg-primary-foreground/20 px-1 font-mono text-xs">+</kbd>
                </Button>
                <Button className="h-11 px-2" disabled={pending || !slot} onClick={() => stepGroup(true, false)}>
                  上一底
                  <kbd className="rounded-sm bg-primary-foreground/20 px-1 font-mono text-xs">-</kbd>
                </Button>
                <Button className="h-11 px-2" disabled={pending || !slot} onClick={() => stepGroup(true, true)}>
                  下一底
                  <kbd className="rounded-sm bg-primary-foreground/20 px-1 font-mono text-xs">+</kbd>
                </Button>
              </div>

            </div>

            <div ref={listRef} className="hidden min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-3 lg:flex">
              {bays
                .filter((b) => bay == null || b.code === bay)
                .map((b) => {
                  const rows = Array.from({ length: b.rowCount }, (_, i) => b.rowCount - i).filter(
                    (r) => row == null || r === row,
                  )
                  const placedHere = positions.filter((p) => p.bay === b.code).length
                  return (
                    <div key={b.code} className="flex flex-col gap-2">
                      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 bg-popover py-1">
                        <h3 className="font-mono text-sm font-semibold">{b.code} 底</h3>
                        <span className="flex items-center gap-1">
                          <button type="button" className="text-xs text-primary" onClick={() => onScope(b.code, null)}>
                            只錄呢底
                          </button>
                          <ClearAreaButton
                            inline
                            compact
                            yard={yard}
                            date={date}
                            bay={b.code}
                            count={placedHere}
                            onCleared={() => {
                              if (bay == null || bay === b.code) {
                                setActive(0)
                                setQuery('')
                              }
                            }}
                          />
                        </span>
                      </div>
                      {rows.map((r) => {
                        const placedRow = positions.filter((p) => p.bay === b.code && p.row === r).length
                        return (
                          <div key={r} role="group" aria-label={`${b.code} 第 ${r} 行`} className="flex flex-col rounded-md border">
                            <div className="flex items-center justify-between gap-2 border-b bg-muted/50 px-3 py-1">
                              <p className="text-xs text-muted-foreground">{r} 行</p>
                              <span className="flex items-center gap-1">
                                <button type="button" className="text-xs text-primary" onClick={() => onScope(b.code, r)}>
                                  只錄呢行
                                </button>
                                <ClearAreaButton
                                  inline
                                  compact
                                  yard={yard}
                                  date={date}
                                  bay={b.code}
                                  row={r}
                                  count={placedRow}
                                  onCleared={() => {
                                    if ((bay == null || bay === b.code) && (row == null || row === r)) {
                                      setActive(0)
                                      setQuery('')
                                    }
                                  }}
                                />
                              </span>
                            </div>
                            <ol className="flex flex-col">
                              {slots
                                .filter((s) => s.bay === b.code && s.row === r)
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
                        )
                      })}
                    </div>
                  )
                })}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
