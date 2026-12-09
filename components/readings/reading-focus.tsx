'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Check, Loader2, NotebookPen, Pencil } from 'lucide-react'
import { updateSetPoint } from '@/app/(app)/[yard]/fridge/actions'
import { BrokenMark } from '@/components/broken-mark'
import { LongRunMark } from '@/components/long-run-mark'
import type { ReadingItem } from '@/components/readings/reading-list'
import type { ReadingDraft } from '@/lib/reading-walk'
import { FLAG_STATUSES, StatusIcon } from '@/components/status-icon'
import { STATUS_LABELS, type ReadingStatus } from '@/lib/fridge-types'
import { sanitizeTemp, toggleMinus } from '@/lib/temp-input'
import { cn } from '@/lib/utils'

const PICKED_STYLE: Record<string, string> = {
  alarm: 'border-destructive bg-destructive/10 text-destructive',
  defrost: 'border-warning bg-warning/15 text-foreground',
  tripped: 'border-caution bg-caution/15 text-foreground',
  rotating_plug: 'border-success bg-success/15 text-foreground',
  not_visible: 'bg-muted text-foreground',
}

const FIELD_STYLE: Partial<Record<ReadingStatus, string>> = {
  alarm: 'border-destructive/60 bg-destructive/5',
  defrost: 'border-warning/60 bg-warning/10',
  tripped: 'border-caution/60 bg-caution/10',
  rotating_plug: 'border-success/60 bg-success/10',
  not_visible: 'bg-muted',
}

/**
 * Area not covered by the keyboard or the fixed mobile tab bar.
 * The sidebar has another nav with the same label; it is not fixed and can measure as empty.
 */
export function readingViewportBottom() {
  const viewport = window.visualViewport
  const top = viewport?.offsetTop ?? 0
  let bottom = top + (viewport?.height ?? window.innerHeight)
  for (const nav of document.querySelectorAll<HTMLElement>('nav[aria-label="場地功能"], nav[aria-label="設定"]')) {
    if (getComputedStyle(nav).position !== 'fixed') continue
    const navTop = nav.getBoundingClientRect().top
    if (navTop > top && navTop < bottom) bottom = navTop
  }
  return { top, bottom }
}

function keyboardInset() {
  const viewport = window.visualViewport
  if (!viewport) return 0
  return Math.max(0, window.innerHeight - viewport.offsetTop - viewport.height)
}

/** Bottom of the visible screen, above the keyboard and the fixed tab bar. */
function visibleBottomLimit() {
  const viewport = window.visualViewport
  let limit = viewport?.height ?? window.innerHeight
  for (const nav of document.querySelectorAll<HTMLElement>('nav')) {
    if (getComputedStyle(nav).position !== 'fixed') continue
    const top = nav.getBoundingClientRect().top
    if (top > 0 && top < limit) limit = top
  }
  return limit
}

function moveDock(dock: HTMLElement, parent: HTMLElement) {
  if (dock.parentElement === parent) return
  const input = dock.querySelector('input')
  const keepFocus = !!input && document.activeElement === input
  dock.dataset.moving = 'true'
  parent.appendChild(dock)
  delete dock.dataset.moving
  if (keepFocus) input?.focus({ preventScroll: true })
}

/** Fill the band from the top of the screen down to the tab bar, above the keyboard. */
function pinDockToScreen(dock: HTMLElement) {
  const viewport = window.visualViewport
  const offsetTop = viewport?.offsetTop ?? 0
  const limit = visibleBottomLimit()
  dock.style.position = 'fixed'
  dock.style.left = '0'
  dock.style.right = '0'
  dock.style.width = '100%'
  dock.style.zIndex = '40'
  dock.style.overflowY = 'auto'
  dock.style.top = `${Math.round(offsetTop)}px`
  dock.style.bottom = `${Math.round(Math.max(0, window.innerHeight - limit - offsetTop))}px`
  for (let pass = 0; pass < 2; pass += 1) {
    const rect = dock.getBoundingClientRect()
    const topError = rect.top
    const bottomError = rect.bottom - limit
    if (Math.abs(topError) <= 1 && Math.abs(bottomError) <= 1) break
    const currentTop = parseFloat(dock.style.top) || 0
    const currentBottom = parseFloat(dock.style.bottom) || 0
    dock.style.top = `${Math.round(currentTop - topError)}px`
    dock.style.bottom = `${Math.round(currentBottom + bottomError)}px`
  }
}

function placeReadingDock(dock: HTMLElement, home: HTMLElement) {
  const inset = keyboardInset()
  if (inset < 80) {
    dock.removeAttribute('data-docked')
    dock.style.position = ''
    dock.style.top = ''
    dock.style.bottom = ''
    dock.style.left = ''
    dock.style.right = ''
    dock.style.width = ''
    dock.style.zIndex = ''
    dock.style.overflowY = ''
    moveDock(dock, home)
    home.style.minHeight = ''
    return
  }
  const alreadyFixed = dock.style.position === 'fixed'
  dock.dataset.docked = 'true'
  if (!alreadyFixed) home.style.minHeight = `${dock.offsetHeight}px`
  pinDockToScreen(dock)
  const placed = dock.getBoundingClientRect()
  if ((placed.height < 80 || placed.width < 10) && dock.parentElement !== document.body) {
    moveDock(dock, document.body)
    pinDockToScreen(dock)
  }
}

export function ReadingFocus({
  index,
  count,
  doneCount,
  item,
  draft,
  done,
  editable,
  canEditSetPoint,
  actions,
  onText,
  onToggleSign,
  onStatus,
  onSetPoint,
  onBlurCommit,
  onPrev,
  onNext,
  onShowList,
}: {
  index: number
  count: number
  doneCount: number
  item: ReadingItem
  draft: ReadingDraft
  done: boolean
  editable: boolean
  canEditSetPoint: boolean
  actions?: ReactNode
  onText: (text: string) => void
  onToggleSign: () => void
  onStatus: (status: ReadingStatus) => void
  onSetPoint: (value: number | null) => void
  onBlurCommit: () => void
  onPrev: () => void
  onNext: () => void
  onShowList: () => void
}) {
  const homeRef = useRef<HTMLDivElement>(null)
  const dockRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const remaining = count - doneCount
  const flagged = draft.status !== 'normal'
  const num = draft.text.trim() && draft.text.trim() !== '-' ? Number(draft.text) : null
  const drift =
    draft.setPoint !== null && num !== null && Number.isFinite(num) && Math.abs(num - draft.setPoint) > 5

  useLayoutEffect(() => {
    const dock = dockRef.current
    const home = homeRef.current
    if (!dock || !home) return
    placeReadingDock(dock, home)
  })

  useEffect(() => {
    const dock = dockRef.current
    const home = homeRef.current
    const input = inputRef.current
    if (!dock || !home) return
    const align = () => placeReadingDock(dock, home)
    input?.addEventListener('focus', align)
    const viewport = window.visualViewport
    viewport?.addEventListener('resize', align)
    viewport?.addEventListener('scroll', align)
    window.addEventListener('resize', align)
    return () => {
      input?.removeEventListener('focus', align)
      viewport?.removeEventListener('resize', align)
      viewport?.removeEventListener('scroll', align)
      window.removeEventListener('resize', align)
      if (dock.parentElement !== home) home.appendChild(dock)
      home.style.minHeight = ''
    }
  }, [])

  useEffect(() => {
    const input = inputRef.current
    if (!input) return
    if (document.activeElement !== input) input.focus({ preventScroll: true })
    const scrollLeft = input.scrollLeft
    input.setSelectionRange(0, input.value.length)
    input.scrollLeft = scrollLeft
  }, [item.id])

  return (
    <div data-reading-focus className="mx-auto flex w-full max-w-lg flex-col gap-3">
      {actions && <div className="flex items-center justify-end">{actions}</div>}

      <div ref={homeRef} data-reading-dock-home>
      <div
        ref={dockRef}
        className="flex flex-col gap-2 bg-background data-[docked=true]:border-t data-[docked=true]:px-4 data-[docked=true]:pb-3 data-[docked=true]:pt-2 data-[docked=true]:shadow-[0_-8px_24px_rgba(0,0,0,0.12)]"
      >
        <div className="flex items-center gap-2">
          {item.longRun && <LongRunMark />}
          {item.broken && <BrokenMark />}
          <h2 className="min-w-0 flex-1 truncate font-mono text-4xl font-bold leading-none" aria-live="polite">
            {item.containerNo}
          </h2>
          {done && draft.save !== 'saving' && <Check className="size-6 shrink-0 text-primary" aria-label="已抄" />}
          {draft.save === 'saving' && (
            <Loader2 className="size-5 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
          )}
        </div>
        <p className="truncate font-mono text-xs font-semibold text-primary">
          {item.location ? `${item.location} · ` : ''}第 {index + 1} / {count}
          <span className="ml-2 font-sans font-normal text-muted-foreground">
            {draft.save === 'saving' ? '儲存中' : remaining === 0 ? '全部抄晒' : `已抄 ${doneCount} · 尚餘 ${remaining}`}
          </span>
        </p>
        {draft.error && <p className="text-sm font-medium text-destructive">{draft.error}</p>}
        {drift && !draft.error && (
          <p className="text-sm font-medium text-destructive">同 Set Point 差超過 5°C，請再確認。</p>
        )}
        <div className="flex items-stretch gap-2">
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={onToggleSign}
            disabled={!editable}
            aria-label="轉正負號"
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border bg-muted font-mono text-2xl font-bold disabled:opacity-50"
          >
            ±
          </button>
          <div
            className={cn(
              'flex h-14 flex-1 items-center gap-2 rounded-md border bg-background px-3 focus-within:ring-2 focus-within:ring-ring',
              FIELD_STYLE[draft.status],
              draft.save === 'error' && 'border-destructive',
            )}
          >
            {flagged && <StatusIcon status={draft.status} className="size-5" decorative />}
            <input
              ref={inputRef}
              value={draft.text}
              disabled={!editable}
              inputMode="decimal"
              enterKeyHint="next"
              autoComplete="off"
              autoCorrect="off"
              aria-label={`${item.containerNo} 溫度`}
              aria-invalid={draft.save === 'error' || undefined}
              placeholder={flagged ? STATUS_LABELS[draft.status] : undefined}
              onChange={(e) => onText(sanitizeTemp(e.target.value))}
              onBlur={() => {
                if (dockRef.current?.dataset.moving === 'true') return
                onBlurCommit()
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                  e.preventDefault()
                  onNext()
                }
              }}
              className={cn(
                'w-full min-w-0 bg-transparent text-center font-mono text-4xl font-semibold tabular-nums outline-none placeholder:text-base placeholder:font-normal placeholder:text-muted-foreground disabled:cursor-not-allowed',
                drift && 'text-destructive',
              )}
            />
            <span className="font-mono text-sm text-muted-foreground" aria-hidden="true">
              °C
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={onPrev}
            disabled={index === 0}
            className="h-11 flex-1 rounded-md border bg-card text-base font-medium disabled:opacity-40"
          >
            上一隻
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={onShowList}
            className="h-11 shrink-0 rounded-md border px-3 text-sm font-medium"
          >
            清單
          </button>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onClick={onNext}
            className="h-11 flex-1 rounded-md bg-primary text-base font-medium text-primary-foreground"
          >
            下一隻
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base text-muted-foreground">
          <span className="max-w-full truncate">{item.customerName}</span>
          <SetPointControl
            item={item}
            setPoint={draft.setPoint}
            editable={editable && canEditSetPoint}
            onSetPoint={onSetPoint}
          />
        </div>
        {item.remark && (
          <p className="flex items-start gap-1 text-sm text-foreground">
            <NotebookPen className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="line-clamp-2 text-pretty">{item.remark}</span>
          </p>
        )}
        {editable && (
          <div role="group" aria-label={`${item.containerNo} 狀態`} className="grid grid-cols-5 gap-1.5">
            {FLAG_STATUSES.map((status) => {
              const picked = draft.status === status
              return (
                <button
                  key={status}
                  type="button"
                  aria-pressed={picked}
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => onStatus(status)}
                  className={cn(
                    'flex h-12 flex-col items-center justify-center gap-0.5 rounded-md border px-0.5 text-[11px] font-medium leading-tight',
                    picked ? PICKED_STYLE[status] : 'bg-background text-muted-foreground',
                  )}
                >
                  <StatusIcon status={status} className="size-4" decorative />
                  {STATUS_LABELS[status]}
                </button>
              )
            })}
          </div>
        )}
      </div>
      </div>
    </div>
  )
}

function SetPointControl({
  item,
  setPoint,
  editable,
  onSetPoint,
}: {
  item: ReadingItem
  setPoint: number | null
  editable: boolean
  onSetPoint: (value: number | null) => void
}) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  function start() {
    setText(setPoint === null ? '' : setPoint.toFixed(1))
    setEditing(true)
  }

  async function commit() {
    const trimmed = text.trim()
    let value: number | null = null
    if (trimmed) {
      value = Number(trimmed)
      if (!Number.isFinite(value) || value < -40 || value > 40) {
        toast.error('Set Point 要喺 -40 至 40 之間')
        return
      }
      value = Math.round(value * 10) / 10
    }
    if (value === setPoint) {
      setEditing(false)
      return
    }
    setSaving(true)
    const res = await updateSetPoint(item.id, value)
    setSaving(false)
    if (res.error) {
      toast.error(`${item.containerNo}：${res.error}`)
      return
    }
    onSetPoint(value)
    setEditing(false)
    toast.success(`${item.containerNo} Set Point 已改為 ${value === null ? '—' : value.toFixed(1)}`)
  }

  if (editing) {
    return (
      <span className="flex items-center gap-1">
        <span className="text-xs">Set</span>
        <button
          type="button"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => setText(toggleMinus)}
          disabled={saving}
          aria-label="負數"
          className="flex h-8 w-8 items-center justify-center rounded-md border bg-muted font-mono text-base font-bold text-foreground"
        >
          -
        </button>
        <input
          autoFocus
          value={text}
          inputMode="decimal"
          autoComplete="off"
          disabled={saving}
          aria-label={`${item.containerNo} Set Point`}
          onChange={(e) => setText(sanitizeTemp(e.target.value))}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Enter') {
              e.preventDefault()
              void commit()
            } else if (e.key === 'Escape') setEditing(false)
          }}
          className="h-8 w-20 rounded-md border bg-background px-2 text-center font-mono text-sm tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
        <button
          type="button"
          onClick={() => void commit()}
          disabled={saving}
          className="flex h-8 items-center rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground disabled:opacity-60"
        >
          {saving ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : '儲存'}
        </button>
      </span>
    )
  }

  if (!editable) {
    return setPoint === null ? null : (
      <span>
        Set <span className="font-mono tabular-nums">{setPoint.toFixed(1)}</span>
      </span>
    )
  }

  return (
    <button
      type="button"
      onClick={start}
      className="flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 hover:border-primary hover:text-primary"
      aria-label={`修改 ${item.containerNo} Set Point`}
    >
      Set <span className="font-mono tabular-nums">{setPoint === null ? '—' : setPoint.toFixed(1)}</span>
      <Pencil className="size-3" aria-hidden="true" />
    </button>
  )
}
