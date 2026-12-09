'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { ChevronDown } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { saveReading } from '@/app/(app)/[yard]/fridge/actions'
import { FLAG_STATUSES, StatusIcon } from '@/components/status-icon'
import { focusAdjacentTempInput } from '@/lib/fridge-focus'
import { STATUS_LABELS, STATUS_ORDER, type Reading, type ReadingStatus } from '@/lib/fridge-types'
import { parseTemp, sanitizeTemp, toggleMinus } from '@/lib/temp-input'
import { cn } from '@/lib/utils'

type SaveState = 'idle' | 'saving' | 'error'

const CHIP_STYLE: Record<string, string> = {
  alarm: 'border-destructive/60 bg-destructive/10 text-destructive',
  defrost: 'border-warning/60 bg-warning/15',
  tripped: 'border-caution/60 bg-caution/15',
  rotating_plug: 'border-success/60 bg-success/15',
  not_visible: 'bg-muted',
}

export function ReadingCell({
  logId,
  date,
  slot,
  label,
  initial,
  setPoint,
  broken = false,
  disabled,
  slotIndex,
}: {
  logId: string
  date: string
  slot: string
  slotIndex: number
  label: string
  initial?: Reading
  setPoint: number | null
  /** 壞櫃：人手輸入的溫度用紅色顯示。 */
  broken?: boolean
  disabled: boolean
}) {
  const router = useRouter()
  const [text, setText] = useState(initial?.value != null ? initial.value.toFixed(1) : '')
  const [status, setStatus] = useState<ReadingStatus>(initial?.status ?? 'normal')
  const [isEstimated, setIsEstimated] = useState(initial?.isEstimated ?? false)
  const [save, setSave] = useState<SaveState>('idle')
  const [focused, setFocused] = useState(false)
  const saved = useRef({ text, status, isEstimated })
  const recordedAtRef = useRef<string | null>(initial?.recordedAt ?? null)
  /** Stable for retries of the same edit; rotate after success. Lazily created (avoid SSR UUID churn). */
  const mutationIdRef = useRef<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const latest = useRef(text)

  function mutationId() {
    if (!mutationIdRef.current) mutationIdRef.current = crypto.randomUUID()
    return mutationIdRef.current
  }

  function updateText(next: string) {
    latest.current = next
    setIsEstimated(false)
    setText(next)
  }

  // Sync state if initial props change
  useEffect(() => {
    const nextText = initial?.value != null ? initial.value.toFixed(1) : ''
    setText(nextText)
    latest.current = nextText
    setStatus(initial?.status ?? 'normal')
    setIsEstimated(initial?.isEstimated ?? false)
    recordedAtRef.current = initial?.recordedAt ?? null
    saved.current = {
      text: nextText,
      status: initial?.status ?? 'normal',
      isEstimated: initial?.isEstimated ?? false,
    }
  }, [initial?.value, initial?.status, initial?.isEstimated, initial?.recordedAt])

  // Native `change` fires on blur after an edit and also when tests dispatch it directly.
  const onNativeChange = useEffectEvent((raw: string) => commit(sanitizeTemp(raw), status))
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    const handler = () => onNativeChange(el.value)
    el.addEventListener('change', handler)
    return () => el.removeEventListener('change', handler)
  }, [])

  async function commit(nextText: string, nextStatus: ReadingStatus, force = false) {
    const trimmed = nextText.trim()
    if (!force && trimmed === saved.current.text && nextStatus === saved.current.status && !isEstimated) {
      return true
    }
    let value: number | null = null
    if (trimmed && trimmed !== '-') {
      value = Number(trimmed)
      if (!Number.isFinite(value) || value < -40 || value > 40) {
        toast.error(`${label}：溫度要喺 -40 至 40 之間`)
        setSave('error')
        return false
      }
      value = Math.round(value * 10) / 10
    }
    setSave('saving')
    const res = await saveReading({
      logId,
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
      toast.error(`${label}：${res.error}`, {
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
      toast.error(`${label}：${res.error}`)
      setSave('error')
      return false
    }
    const display = value === null ? '' : value.toFixed(1)
    saved.current = { text: display, status: nextStatus, isEstimated: false }
    recordedAtRef.current = res.recordedAt ?? null
    mutationIdRef.current = crypto.randomUUID()
    if (latest.current.trim() === trimmed || force) {
      latest.current = display
      setText(display)
    }
    setIsEstimated(false)
    setSave('idle')
    return true
  }

  function toggleSign() {
    const next = toggleMinus(latest.current)
    updateText(next)
    if (parseTemp(next) !== null) void commit(next, status)
  }

  function pickStatus(s: ReadingStatus) {
    const next = s === status ? 'normal' : s
    setStatus(next)
    void commit(latest.current, next)
  }

  const num = text.trim() && text.trim() !== '-' ? Number(text) : null
  const drift = setPoint !== null && num !== null && Number.isFinite(num) && Math.abs(num - setPoint) > 5
  const flagged = status !== 'normal'
  const hasValue = Boolean(text.trim()) && text.trim() !== '-'
  const manualBroken = broken && hasValue && !isEstimated
  const confirmed = !flagged && !hasValue && Boolean(initial?.confirmed)
  const showTools = focused && !disabled

  return (
    <div className="flex flex-col gap-1">
      <div
        className={cn(
          'relative flex h-10 items-stretch overflow-hidden rounded-md border bg-background transition-colors focus-within:ring-2 focus-within:ring-ring',
          status === 'alarm' && 'border-destructive/60 bg-destructive/10',
          status === 'defrost' && 'border-warning/60 bg-warning/10',
          flagged && status !== 'alarm' && status !== 'defrost' && 'bg-muted',
          isEstimated && hasValue && 'border-amber-500/40 bg-amber-500/5 dark:bg-amber-500/10',
          save === 'error' && 'border-destructive',
          save === 'saving' && 'opacity-70',
        )}
        title={
          manualBroken ? `${label}：壞櫃，人手輸入` : isEstimated ? `${label}：自動估算數據` : flagged ? STATUS_LABELS[status] : undefined
        }
      >
        {showTools && (
          <button
            type="button"
            tabIndex={-1}
            onPointerDown={(e) => e.preventDefault()}
            onClick={toggleSign}
            aria-label="切換正負號"
            className="flex w-8 shrink-0 items-center justify-center border-r bg-muted font-mono text-xs font-bold"
          >
            +/-
          </button>
        )}
        {flagged && !showTools && (
          <span className="flex items-center pl-1.5">
            <StatusIcon status={status} decorative={!hasValue} />
          </span>
        )}
        <input
          value={text}
          disabled={disabled}
          inputMode="decimal"
          enterKeyHint="next"
          aria-label={`${label} 溫度${manualBroken ? '（壞櫃，人手輸入）' : isEstimated ? '（估算數據）' : ''}`}
          placeholder={flagged ? STATUS_LABELS[status] : confirmed ? '正常' : '—'}
          ref={inputRef}
          data-slot-index={slotIndex}
          onChange={(e) => updateText(sanitizeTemp(e.target.value))}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Enter') {
              e.preventDefault()
              void (async () => {
                const ok = await commit(latest.current, status)
                if (!ok) return
                const el = inputRef.current
                if (el) focusAdjacentTempInput(el, 1)
              })()
            } else if (e.key === 'ArrowDown' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              const el = inputRef.current
              if (el) focusAdjacentTempInput(el, 1)
            } else if (e.key === 'ArrowUp' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault()
              const el = inputRef.current
              if (el) focusAdjacentTempInput(el, -1)
            }
          }}
          className={cn(
            'temp-input w-full min-w-0 bg-transparent px-1.5 text-center font-mono text-sm tabular-nums outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed',
            (drift || manualBroken) && 'font-semibold text-destructive',
            isEstimated && hasValue && 'italic font-medium text-amber-700 dark:text-amber-300',
            flagged && 'placeholder:font-sans placeholder:text-xs placeholder:font-medium placeholder:text-foreground',
            confirmed && 'placeholder:text-primary',
          )}
        />
        {isEstimated && hasValue && (
          <span className="pointer-events-none absolute right-5 top-0.5 text-[8px] font-semibold tracking-tighter text-amber-600/80 dark:text-amber-400/80">
            估算
          </span>
        )}
        {!disabled && (
          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex w-7 shrink-0 items-center justify-center border-l text-muted-foreground hover:bg-muted md:w-5"
              aria-label={`${label} 狀態：${STATUS_LABELS[status]}`}
            >
              <ChevronDown className="size-3.5 md:size-3" aria-hidden="true" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {STATUS_ORDER.map((s) => (
                <DropdownMenuItem
                  key={s}
                  onClick={() => {
                    setStatus(s)
                    void commit(latest.current, s)
                  }}
                  className={cn('gap-2', s === status && 'font-semibold')}
                >
                  {s === 'normal' ? <span className="size-4" aria-hidden="true" /> : <StatusIcon status={s} decorative />}
                  {STATUS_LABELS[s]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {!disabled && (focused || flagged) && (
        <div className="flex flex-wrap gap-1 md:hidden" role="group" aria-label={`${label} 狀態`}>
          {FLAG_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => pickStatus(s)}
              className={cn(
                'inline-flex h-8 items-center gap-1 rounded-md border px-2 text-xs',
                status === s ? CHIP_STYLE[s] : 'bg-background text-muted-foreground',
              )}
              aria-pressed={status === s}
            >
              <StatusIcon status={s} decorative className="size-3.5" />
              {STATUS_LABELS[s]}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
