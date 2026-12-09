'use client'

import { useRef, type ReactNode, type RefObject } from 'react'
import { ReadingCard } from '@/components/readings/reading-card'
import { readingViewportBottom } from '@/components/readings/reading-focus'
import type { Reading, ReadingStatus } from '@/lib/fridge-types'

export type ReadingItem = {
  id: string
  containerNo: string
  customerName: string
  setPoint: number | null
  initial?: Reading
  location?: string
  anchorId?: string
  longRun?: boolean
  broken?: boolean
  remark?: string
  /** Uncommitted temperature text, used when the list is opened from one-at-a-time entry. */
  seedText?: string
}

export type ReadingLive = {
  text: string
  status: ReadingStatus
  setPoint: number | null
  recordedAt: string | null
}

/** Scroll inside <main>. The document itself does not scroll. */
function revealCard(el: HTMLInputElement) {
  const scroller = el.closest('main')
  if (!scroller) return
  const { top: viewTop, bottom: viewBottom } = readingViewportBottom()
  const sticky = scroller.querySelector<HTMLElement>('[data-reading-sticky]')
  const bandTop = Math.max(viewTop, sticky?.getBoundingClientRect().bottom ?? viewTop) + 8
  const bandBottom = viewBottom - 8
  const card = el.closest<HTMLElement>('[data-reading-card]') ?? el
  const cardTop = card.getBoundingClientRect().top
  const inputBottom = el.getBoundingClientRect().bottom
  let delta = cardTop - bandTop
  if (inputBottom - delta > bandBottom) delta += inputBottom - delta - bandBottom
  if (Math.abs(delta) > 1) scroller.scrollBy({ top: delta, behavior: 'auto' })
}

export function ReadingList({
  date,
  slot,
  items,
  editable,
  canEditSetPoint = false,
  done,
  onDoneChange,
  onLiveChange,
  onOpenFocus,
  skipBlurRef,
  toolbar,
  renderActions,
}: {
  date: string
  slot: string
  items: ReadingItem[]
  editable: boolean
  canEditSetPoint?: boolean
  done: ReadonlySet<string>
  onDoneChange: (id: string, done: boolean) => void
  onLiveChange?: (id: string, snap: ReadingLive) => void
  onOpenFocus?: (id: string) => void
  skipBlurRef?: RefObject<boolean>
  toolbar?: ReactNode
  renderActions?: (item: ReadingItem) => ReactNode
}) {
  const inputs = useRef(new Map<string, HTMLInputElement>())
  const remaining = items.length - done.size

  function focusNext(index: number) {
    const next = items[index + 1]
    if (!next) return
    const el = inputs.current.get(next.id)
    if (!el) return
    el.focus({ preventScroll: true })
    revealCard(el)
  }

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
        {toolbar}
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
              onDoneChange={onDoneChange}
              onNext={() => focusNext(i)}
              canEditSetPoint={canEditSetPoint}
              actions={renderActions?.(item)}
              onLiveChange={onLiveChange ? (snap) => onLiveChange(item.id, snap) : undefined}
              onOpenFocus={onOpenFocus ? () => onOpenFocus(item.id) : undefined}
              skipBlurRef={skipBlurRef}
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
