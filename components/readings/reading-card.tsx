'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { Check, Loader2 } from 'lucide-react'
import { saveReading } from '@/app/(app)/[yard]/fridge/actions'
import type { ReadingItem } from '@/components/readings/reading-list'
import { STATUS_LABELS, STATUS_ORDER, type ReadingStatus } from '@/lib/fridge-types'
import { cn } from '@/lib/utils'

type SaveState = 'idle' | 'saving' | 'error'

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
}) {
  const [text, setText] = useState(item.initial?.value != null ? item.initial.value.toFixed(1) : '')
  const [status, setStatus] = useState<ReadingStatus>(item.initial?.status ?? 'normal')
  const [save, setSave] = useState<SaveState>('idle')
  const saved = useRef({ text, status })

  async function commit(nextText: string, nextStatus: ReadingStatus) {
    const trimmed = nextText.trim()
    if (trimmed === saved.current.text && nextStatus === saved.current.status) return true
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
      mutationId: crypto.randomUUID(),
    })
    if (res.error) {
      toast.error(`${item.containerNo}：${res.error}`)
      setSave('error')
      return false
    }
    const display = value === null ? '' : value.toFixed(1)
    saved.current = { text: display, status: nextStatus }
    setText(display)
    setSave('idle')
    onDoneChange(item.id, value !== null || nextStatus !== 'normal')
    return true
  }

  function toggleSign() {
    setText((t) => (t.startsWith('-') ? t.slice(1) : `-${t}`))
  }

  function pickStatus(s: ReadingStatus) {
    const next = s === status ? 'normal' : s
    setStatus(next)
    commit(text, next)
  }

  const num = text.trim() && text.trim() !== '-' ? Number(text) : null
  const drift = item.setPoint !== null && num !== null && Number.isFinite(num) && Math.abs(num - item.setPoint) > 5
  const flagged = status !== 'normal'

  return (
    <article
      aria-label={`${index}. ${item.containerNo}`}
      className={cn(
        'flex flex-col gap-3 rounded-lg border bg-card p-4 transition-colors',
        done && 'border-primary/40',
        save === 'error' && 'border-destructive',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-mono text-lg font-bold tracking-wide">{item.containerNo}</span>
          <span className="truncate text-sm text-muted-foreground">
            {item.customerName}
            {item.setPoint !== null && (
              <>
                ・Set <span className="font-mono tabular-nums">{item.setPoint.toFixed(1)}</span>
              </>
            )}
          </span>
        </div>
        <span className="flex size-7 shrink-0 items-center justify-center" aria-hidden="true">
          {save === 'saving' ? (
            <Loader2 className="size-5 animate-spin text-muted-foreground" />
          ) : done && save === 'idle' ? (
            <Check className="size-5 text-primary" />
          ) : (
            <span className="font-mono text-xs tabular-nums text-muted-foreground">{index}</span>
          )}
        </span>
      </div>

      <div className="flex items-stretch gap-2">
        <button
          type="button"
          onClick={toggleSign}
          disabled={!editable}
          aria-label="轉正負號"
          className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border bg-muted font-mono text-xl font-bold disabled:opacity-50"
        >
          ±
        </button>
        <div
          className={cn(
            'flex h-14 flex-1 items-center rounded-md border bg-background px-3 focus-within:ring-2 focus-within:ring-ring',
            flagged && 'border-accent bg-accent/10',
          )}
        >
          <input
            ref={registerInput}
            value={text}
            disabled={!editable}
            inputMode="decimal"
            enterKeyHint="next"
            autoComplete="off"
            aria-label={`${item.containerNo} 溫度`}
            aria-invalid={save === 'error' || undefined}
            placeholder={flagged ? STATUS_LABELS[status] : '溫度'}
            onChange={(e) => setText(e.target.value.replace(/[^\d.\-]/g, ''))}
            onBlur={() => commit(text, status)}
            onKeyDown={async (e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                e.preventDefault()
                if (await commit(text, status)) onNext()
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
        <div role="group" aria-label={`${item.containerNo} 狀態`} className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {STATUS_ORDER.filter((s) => s !== 'normal').map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={status === s}
              onClick={() => pickStatus(s)}
              className={cn(
                'h-10 rounded-md border text-sm font-medium transition-colors',
                status === s ? 'border-accent bg-accent text-accent-foreground' : 'bg-background hover:bg-muted',
              )}
            >
              {STATUS_LABELS[s]}
            </button>
          ))}
        </div>
      )}
    </article>
  )
}
