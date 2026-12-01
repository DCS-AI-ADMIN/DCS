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
import { StatusIcon } from '@/components/status-icon'
import { STATUS_LABELS, STATUS_ORDER, type Reading, type ReadingStatus } from '@/lib/fridge-types'
import { sanitizeTemp } from '@/lib/temp-input'
import { cn } from '@/lib/utils'

type SaveState = 'idle' | 'saving' | 'error'

export function ReadingCell({
  logId,
  date,
  slot,
  label,
  initial,
  setPoint,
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
  disabled: boolean
}) {
  const router = useRouter()
  const [text, setText] = useState(initial?.value != null ? initial.value.toFixed(1) : '')
  const [status, setStatus] = useState<ReadingStatus>(initial?.status ?? 'normal')
  const [isEstimated, setIsEstimated] = useState(initial?.isEstimated ?? false)
  const [save, setSave] = useState<SaveState>('idle')
  const saved = useRef({ text, status, isEstimated })
  const recordedAtRef = useRef<string | null>(initial?.recordedAt ?? null)
  /** Stable for retries of the same edit; rotate after success. */
  const mutationIdRef = useRef(crypto.randomUUID())
  const inputRef = useRef<HTMLInputElement>(null)

  // Sync state if initial props change
  useEffect(() => {
    setText(initial?.value != null ? initial.value.toFixed(1) : '')
    setStatus(initial?.status ?? 'normal')
    setIsEstimated(initial?.isEstimated ?? false)
    recordedAtRef.current = initial?.recordedAt ?? null
    saved.current = {
      text: initial?.value != null ? initial.value.toFixed(1) : '',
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
    if (!force && trimmed === saved.current.text && nextStatus === saved.current.status && !isEstimated) return
    let value: number | null = null
    if (trimmed) {
      value = Number(trimmed)
      if (!Number.isFinite(value) || value < -40 || value > 40) {
        toast.error(`${label}：溫度要喺 -40 至 40 之間`)
        setSave('error')
        return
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
      mutationId: mutationIdRef.current,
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
      return
    }
    if (res.error) {
      toast.error(`${label}：${res.error}`)
      setSave('error')
      return
    }
    const display = value === null ? '' : value.toFixed(1)
    saved.current = { text: display, status: nextStatus, isEstimated: false }
    recordedAtRef.current = res.recordedAt ?? null
    mutationIdRef.current = crypto.randomUUID()
    setText(display)
    setIsEstimated(false)
    setSave('idle')
  }

  const num = text.trim() ? Number(text) : null
  const drift = setPoint !== null && num !== null && Number.isFinite(num) && Math.abs(num - setPoint) > 5
  const flagged = status !== 'normal'
  const hasValue = Boolean(text.trim())
  const confirmed = !flagged && !hasValue && Boolean(initial?.confirmed)

  return (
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
      title={isEstimated ? `${label}：自動估算數據` : flagged ? STATUS_LABELS[status] : undefined}
    >
      {flagged && (
        <span className="flex items-center pl-1.5">
          <StatusIcon status={status} decorative={!hasValue} />
        </span>
      )}
      <input
        value={text}
        disabled={disabled}
        inputMode="decimal"
        enterKeyHint="next"
        aria-label={`${label} 溫度${isEstimated ? '（估算數據）' : ''}`}
        placeholder={flagged ? STATUS_LABELS[status] : confirmed ? '正常' : '—'}
        ref={inputRef}
        data-slot-index={slotIndex}
        onChange={(e) => {
          setIsEstimated(false)
          setText(sanitizeTemp(e.target.value))
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.currentTarget.blur()
          }
        }}
        className={cn(
          'temp-input w-full min-w-0 bg-transparent px-1.5 text-center font-mono text-sm tabular-nums outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed',
          drift && 'font-semibold text-destructive',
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
            className="flex w-5 shrink-0 items-center justify-center border-l text-muted-foreground hover:bg-muted"
            aria-label={`${label} 狀態：${STATUS_LABELS[status]}`}
          >
            <ChevronDown className="size-3" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {STATUS_ORDER.map((s) => (
              <DropdownMenuItem
                key={s}
                onClick={() => {
                  setStatus(s)
                  commit(text, s)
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
  )
}
