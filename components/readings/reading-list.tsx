'use client'

import { useCallback, useRef, useState, type ReactNode } from 'react'
import { ReadingCard } from '@/components/readings/reading-card'
import type { Reading } from '@/lib/fridge-types'

export type ReadingItem = {
  id: string
  containerNo: string
  customerName: string
  setPoint: number | null
  initial?: Reading
  location?: string
  anchorId?: string
  longRun?: boolean
  remark?: string
}

function isDone(r?: Reading) {
  if (!r) return false
  if (r.confirmed) return true
  if (r.value !== null) return true
  if (r.status !== 'normal') return true
  return false
}

export function ReadingList({
  date,
  slot,
  items,
  editable,
  canEditSetPoint = false,
  renderActions,
}: {
  date: string
  slot: string
  items: ReadingItem[]
  editable: boolean
  canEditSetPoint?: boolean
  renderActions?: (item: ReadingItem) => ReactNode
}) {
  const [done, setDone] = useState(() => new Set(items.filter((i) => isDone(i.initial)).map((i) => i.id)))
  const inputs = useRef(new Map<string, HTMLInputElement>())

  const markDone = useCallback((id: string, value: boolean) => {
    setDone((prev) => {
      if (prev.has(id) === value) return prev
      const next = new Set(prev)
      if (value) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])

  function focusNext(index: number) {
    const next = items[index + 1]
    if (!next) return
    const el = inputs.current.get(next.id)
    if (!el) return
    el.focus({ preventScroll: true })
    liftToTop(el)
    // The on-screen keypad can open after focus and push the page; lift again once it settles.
    window.setTimeout(() => liftToTop(el), 350)
  }

  function liftToTop(el: HTMLElement) {
    const card = el.closest<HTMLElement>('[data-reading-card]') ?? el
    const top = card.getBoundingClientRect().top + window.scrollY - stickyOffset() - 8
    window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
  }

  // Sum the heights of every sticky/fixed bar pinned to the top so the card lands just below them.
  function stickyOffset() {
    return [...document.querySelectorAll<HTMLElement>('header, [data-reading-sticky]')]
      .filter((el) => {
        const pos = getComputedStyle(el).position
        return pos === 'sticky' || pos === 'fixed'
      })
      .reduce((sum, el) => sum + el.offsetHeight, 0)
  }

  const remaining = items.length - done.size

  return (
    <div className="flex flex-col gap-3">
      <div data-reading-sticky className="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-3 border-b bg-background/95 px-4 py-2 backdrop-blur">
        <span className="text-sm font-medium" aria-live="polite">
          已抄 <span className="font-mono tabular-nums">{done.size}</span> / <span className="font-mono tabular-nums">{items.length}</span>
        </span>
        <div className="h-2 w-32 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <div
            className="h-full bg-primary transition-all"
            style={{ width: `${items.length ? (done.size / items.length) * 100 : 0}%` }}
          />
        </div>
        <span className="text-sm text-muted-foreground">{remaining === 0 ? '全部抄晒' : `尚餘 ${remaining}`}</span>
      </div>

      <ol className="flex flex-col gap-3">
        {items.map((item, i) => (
          <li key={item.id}>
            <ReadingCard
              index={i + 1}
              item={item}
              date={date}
              slot={slot}
              editable={editable}
              done={done.has(item.id)}
              onDoneChange={markDone}
              onNext={() => focusNext(i)}
              canEditSetPoint={canEditSetPoint}
              actions={renderActions?.(item)}
              registerInput={(el) => {
                if (el) inputs.current.set(item.id, el)
                else inputs.current.delete(item.id)
              }}
            />
          </li>
        ))}
      </ol>
    </div>
  )
}
