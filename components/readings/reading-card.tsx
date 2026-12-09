'use client'

import { useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Check, NotebookPen, Loader2, Pencil } from 'lucide-react'
import { BrokenMark } from '@/components/broken-mark'
import { LongRunMark } from '@/components/long-run-mark'
import { saveReading, updateSetPoint } from '@/app/(app)/[yard]/fridge/actions'
import type { ReadingItem, ReadingLive } from '@/components/readings/reading-list'
import { FLAG_STATUSES, StatusIcon } from '@/components/status-icon'
import { STATUS_LABELS, type ReadingStatus } from '@/lib/fridge-types'
import { parseTemp, sanitizeTemp, toggleMinus } from '@/lib/temp-input'
import { cn } from '@/lib/utils'

type SaveState = 'idle' | 'saving' | 'error'

const PICKED_STYLE: Record<string, string> = {
  alarm: 'border-destructive bg-destructive/10 text-destructive',
  defrost: 'border-warning bg-warning/15 text-foreground',
  tripped: 'border-caution bg-caution/15 text-foreground',
  rotating_plug: 'border-success bg-success/15 text-foreground',
}

const CARD_BORDER: Partial<Record<ReadingStatus, string>> = {
  alarm: 'border-destructive/60',
  defrost: 'border-warning/60',
  tripped: 'border-caution/60',
  rotating_plug: 'border-success/60',
}

/** Keep「2行」together on the second line instead of splitting the number from 行. */
function LocationLabel({ location }: { location: string }) {
  const breakAt = location.indexOf('・')
  const head = breakAt === -1 ? location : location.slice(0, breakAt)
  const tail = breakAt === -1 ? '' : location.slice(breakAt + 1)
  return (
    <span className="flex flex-col font-mono text-xs font-medium leading-snug tracking-wider text-primary">
      <span>{head}</span>
      {tail ? <span className="whitespace-nowrap">{tail}</span> : null}
    </span>
  )
}

const FIELD_STYLE: Partial<Record<ReadingStatus, string>> = {
  alarm: 'border-destructive/60 bg-destructive/5',
  defrost: 'border-warning/60 bg-warning/10',
  tripped: 'border-caution/60 bg-caution/10',
  rotating_plug: 'border-success/60 bg-success/10',
  not_visible: 'bg-muted',
}

export function ReadingCard({
  index,
  item,
  date,
  slot,
  editable,
  done,
  onDoneChange,
  onNext,
  registerInput,
  canEditSetPoint = false,
  actions,
  onLiveChange,
  onOpenFocus,
  skipBlurRef,
}: {
  index: number
  item: ReadingItem
  date: string
  slot: string
  editable: boolean
  done: boolean
  onDoneChange: (id: string, done: boolean) => void
  onNext: () => void
  registerInput: (el: HTMLInputElement | null) => void
  canEditSetPoint?: boolean
  actions?: ReactNode
  onLiveChange?: (snap: ReadingLive) => void
  onOpenFocus?: () => void
  skipBlurRef?: { current: boolean }
}) {
  const [text, setText] = useState(
    item.seedText !== undefined ? item.seedText : item.initial?.value != null ? item.initial.value.toFixed(1) : '',
  )
  const [status, setStatus] = useState<ReadingStatus>(item.initial?.status ?? 'normal')
  const [save, setSave] = useState<SaveState>('idle')
  const [setPoint, setSetPoint] = useState(item.setPoint)
  const [spEditing, setSpEditing] = useState(false)
  const [spText, setSpText] = useState('')
  const [spSaving, setSpSaving] = useState(false)
  const router = useRouter()
  const saved = useRef({ text, status })
  const latest = useRef(text)
  const recordedAtRef = useRef<string | null>(item.initial?.recordedAt ?? null)
  const mutationIdRef = useRef<string | null>(null)

  function mutationId() {
    if (!mutationIdRef.current) mutationIdRef.current = crypto.randomUUID()
    return mutationIdRef.current
  }

  function report(partial: Partial<ReadingLive> = {}) {
    onLiveChange?.({
      text: partial.text ?? latest.current,
      status: partial.status ?? status,
      setPoint: partial.setPoint ?? setPoint,
      recordedAt: partial.recordedAt !== undefined ? partial.recordedAt : recordedAtRef.current,
    })
  }

  function updateText(next: string) {
    latest.current = next
    setText(next)
    report({ text: next })
  }

  async function commit(nextText: string, nextStatus: ReadingStatus, force = false) {
    const trimmed = nextText.trim()
    if (!force && trimmed === saved.current.text && nextStatus === saved.current.status) return true
    let value: number | null = null
    if (trimmed && trimmed !== '-') {
      value = Number(trimmed)
      if (!Number.isFinite(value) || value < -40 || value > 40) {
        toast.error(`${item.containerNo}：溫度要喺 -40 至 40 之間`)
        setSave('error')
        return false
      }
      value = Math.round(value * 10) / 10
    }
    setSave('saving')
    const res = await saveReading({
      logId: item.id,
      date,
      slot,
      value,
      status: nextStatus,
      mutationId: mutationId(),
      expectedRecordedAt: recordedAtRef.current,
      force,
    })
    if (res.conflict) {
      setSave('error')
      toast.error(`${item.containerNo}：${res.error}`, {
        duration: 8000,
        action: {
          label: '強制覆寫',
          onClick: () => {
            void commit(nextText, nextStatus, true)
          },
        },
        cancel: {
          label: '重載',
          onClick: () => router.refresh(),
        },
      })
      return false
    }
    if (res.error) {
      toast.error(`${item.containerNo}：${res.error}`)
      setSave('error')
      return false
    }
    const display = value === null ? '' : value.toFixed(1)
    saved.current = { text: display, status: nextStatus }
    recordedAtRef.current = res.recordedAt ?? null
    mutationIdRef.current = crypto.randomUUID()
    if (latest.current.trim() === trimmed || force) updateText(display)
    report({ text: latest.current, status: nextStatus, recordedAt: recordedAtRef.current })
    setSave('idle')
    onDoneChange(item.id, value !== null || nextStatus !== 'normal')
    return true
  }

  function toggleSign() {
    const next = toggleMinus(latest.current)
    updateText(next)
    if (parseTemp(next) !== null) commit(next, status)
  }

  function pickStatus(s: ReadingStatus) {
    const next = s === status ? 'normal' : s
    setStatus(next)
    report({ status: next })
    void commit(latest.current, next)
  }

  function startSetPoint() {
    setSpText(setPoint === null ? '' : setPoint.toFixed(1))
    setSpEditing(true)
  }

  async function commitSetPoint() {
    const trimmed = spText.trim()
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
      setSpEditing(false)
      return
    }
    setSpSaving(true)
    const res = await updateSetPoint(item.id, value)
    setSpSaving(false)
    if (res.error) {
      toast.error(`${item.containerNo}：${res.error}`)
      return
    }
    setSetPoint(value)
    report({ setPoint: value })
    setSpEditing(false)
    toast.success(`${item.containerNo} Set Point 已改為 ${value === null ? '—' : value.toFixed(1)}`)
  }

  const num = text.trim() && text.trim() !== '-' ? Number(text) : null
  const drift = setPoint !== null && num !== null && Number.isFinite(num) && Math.abs(num - setPoint) > 5
  const flagged = status !== 'normal'

  return (
    <article
      data-reading-card
      id={item.anchorId}
      aria-label={`${index}. ${item.containerNo}`}
      className={cn(
        'flex scroll-mt-32 flex-col gap-3 rounded-lg border bg-card p-4 transition-colors',
        done && 'border-primary/40',
        CARD_BORDER[status],
        save === 'error' && 'border-destructive',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          {item.location && <LocationLabel location={item.location} />}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span className="truncate">{item.customerName}</span>
            {spEditing ? (
              <span className="flex items-center gap-1">
                <label htmlFor={`sp-${item.id}`} className="text-xs">
                  Set
                </label>
                <button
                  type="button"
                  onPointerDown={(e) => e.preventDefault()}
                  onClick={() => setSpText(toggleMinus)}
                  disabled={spSaving}
                  aria-label="負數"
                  className="flex h-8 w-8 items-center justify-center rounded-md border bg-muted font-mono text-base font-bold text-foreground"
                >
                  -
                </button>
                <input
                  id={`sp-${item.id}`}
                  autoFocus
                  value={spText}
                  inputMode="decimal"
                  autoComplete="off"
                  disabled={spSaving}
                  onChange={(e) => setSpText(sanitizeTemp(e.target.value))}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      commitSetPoint()
                    } else if (e.key === 'Escape') setSpEditing(false)
                  }}
                  className="h-8 w-20 rounded-md border bg-background px-2 text-center font-mono text-sm tabular-nums text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                <button
                  type="button"
                  onClick={commitSetPoint}
                  disabled={spSaving}
                  className="flex h-8 items-center gap-1 rounded-md bg-primary px-2 text-xs font-medium text-primary-foreground disabled:opacity-60"
                >
                  {spSaving ? <Loader2 className="size-3 animate-spin" aria-hidden="true" /> : null}
                  儲存
                </button>
                <button
                  type="button"
                  onClick={() => setSpEditing(false)}
                  className="h-8 rounded-md px-2 text-xs hover:bg-muted"
                >
                  取消
                </button>
              </span>
            ) : canEditSetPoint && editable ? (
              <button
                type="button"
                onClick={startSetPoint}
                className="flex items-center gap-1 rounded-md border border-dashed px-2 py-0.5 hover:border-primary hover:text-primary"
                aria-label={`修改 ${item.containerNo} Set Point`}
              >
                Set <span className="font-mono tabular-nums">{setPoint === null ? '—' : setPoint.toFixed(1)}</span>
                <Pencil className="size-3" aria-hidden="true" />
              </button>
            ) : (
              setPoint !== null && (
                <span>
                  Set <span className="font-mono tabular-nums">{setPoint.toFixed(1)}</span>
                </span>
              )
            )}
          </div>
          <span className="flex min-w-0 items-center gap-1.5">
            {item.longRun && <LongRunMark />}
            {item.broken && <BrokenMark />}
            <span className="font-mono text-lg font-bold tracking-wide">{item.containerNo}</span>
          </span>
          {item.remark && (
            <span className="flex items-start gap-1 text-sm text-foreground">
              <NotebookPen className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="sr-only">備註：</span>
              <span className="text-pretty">{item.remark}</span>
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {onOpenFocus && (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault()
                if (skipBlurRef) skipBlurRef.current = true
              }}
              onClick={onOpenFocus}
              className="h-9 rounded-md border px-2 text-xs font-medium text-primary"
            >
              抄呢隻
            </button>
          )}
          {actions}
          <span className="flex size-7 items-center justify-center" aria-hidden="true">
            {save === 'saving' ? (
              <Loader2 className="size-5 animate-spin text-muted-foreground" />
            ) : done && save === 'idle' ? (
              <Check className="size-5 text-primary" />
            ) : (
              <span className="font-mono text-xs tabular-nums text-muted-foreground">{index}</span>
            )}
          </span>
        </div>
      </div>

      <div className="flex items-stretch gap-2">
        <button
          type="button"
          onPointerDown={(e) => e.preventDefault()}
          onClick={toggleSign}
          disabled={!editable}
          aria-label="轉正負號"
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border bg-muted font-mono text-xl font-bold disabled:opacity-50"
        >
          ±
        </button>
        <div
          className={cn(
            'flex h-14 flex-1 items-center gap-2 rounded-md border bg-background px-3 focus-within:ring-2 focus-within:ring-ring',
            FIELD_STYLE[status],
          )}
        >
          {flagged && <StatusIcon status={status} className="size-5" decorative />}
          <input
            ref={registerInput}
            value={text}
            disabled={!editable}
            inputMode="decimal"
            enterKeyHint="next"
            autoComplete="off"
            aria-label={`${item.containerNo} 溫度`}
            aria-invalid={save === 'error' || undefined}
            placeholder={flagged ? STATUS_LABELS[status] : undefined}
            onChange={(e) => updateText(sanitizeTemp(e.target.value))}
            onBlur={() => {
              if (skipBlurRef?.current) return
              void commit(latest.current, status)
            }}
            onKeyDown={async (e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault()
                if (await commit(latest.current, status)) onNext()
              }
            }}
            className={cn(
              'w-full min-w-0 bg-transparent text-center font-mono text-2xl font-semibold tabular-nums outline-none placeholder:text-base placeholder:font-normal placeholder:text-muted-foreground disabled:cursor-not-allowed',
              drift && 'text-destructive',
            )}
          />
          <span className="font-mono text-sm text-muted-foreground" aria-hidden="true">
            °C
          </span>
        </div>
      </div>

      {drift && <p className="text-sm font-medium text-destructive">同 Set Point 差超過 5°C，請再確認。</p>}

      {editable && (
        <div role="group" aria-label={`${item.containerNo} 狀態`} className="flex gap-2">
          {FLAG_STATUSES.map((s) => {
            const picked = status === s
            return (
              <button
                key={s}
                type="button"
                aria-pressed={picked}
                aria-label={STATUS_LABELS[s]}
                title={STATUS_LABELS[s]}
                onClick={() => pickStatus(s)}
                className={cn(
                  'flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border px-2 text-sm font-medium transition-all',
                  picked
                    ? (PICKED_STYLE[s] ?? 'border-foreground/40 bg-muted text-foreground') + ' flex-1'
                    : 'flex-1 bg-background hover:bg-muted sm:flex-none sm:px-3',
                )}
              >
                <StatusIcon status={s} className="size-5" decorative />
                {picked && <span className="truncate">{STATUS_LABELS[s]}</span>}
              </button>
            )
          })}
        </div>
      )}
    </article>
  )
}
