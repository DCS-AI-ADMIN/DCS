'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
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
  const [text, setText] = useState(initial?.value != null ? initial.value.toFixed(1) : '')
  const [status, setStatus] = useState<ReadingStatus>(initial?.status ?? 'normal')
  const [save, setSave] = useState<SaveState>('idle')
  const saved = useRef({ text, status })
  const inputRef = useRef<HTMLInputElement>(null)

  // Native `change` fires on blur after an edit and also when tests dispatch it directly.
  const onNativeChange = useEffectEvent((raw: string) => commit(sanitizeTemp(raw), status))
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    const handler = () => onNativeChange(el.value)
    el.addEventListener('change', handler)
    return () => el.removeEventListener('change', handler)
  }, [])

  async function commit(nextText: string, nextStatus: ReadingStatus) {
    const trimmed = nextText.trim()
    if (trimmed === saved.current.text && nextStatus === saved.current.status) return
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
    const res = await saveReading({ logId, date, slot, value, status: nextStatus, mutationId: crypto.randomUUID() })
    if (res.error) {
      toast.error(`${label}：${res.error}`)
      setSave('error')
      return
    }
    const display = value === null ? '' : value.toFixed(1)
    saved.current = { text: display, status: nextStatus }
    setText(display)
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
        'flex h-10 items-stretch overflow-hidden rounded-md border bg-background transition-colors focus-within:ring-2 focus-within:ring-ring',
        status === 'alarm' && 'border-destructive/60 bg-destructive/10',
        status === 'defrost' && 'border-warning/60 bg-warning/10',
        flagged && status !== 'alarm' && status !== 'defrost' && 'bg-muted',
        save === 'error' && 'border-destructive',
        save === 'saving' && 'opacity-70',
      )}
      title={flagged ? STATUS_LABELS[status] : undefined}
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
        aria-label={`${label} 溫度`}
        placeholder={flagged ? STATUS_LABELS[status] : confirmed ? '正常' : '—'}
        ref={inputRef}
        data-slot-index={slotIndex}
        onChange={(e) => setText(sanitizeTemp(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) {
            e.currentTarget.blur()
          }
        }}
        className={cn(
          'temp-input w-full min-w-0 bg-transparent px-1.5 text-center font-mono text-sm tabular-nums outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed',
          drift && 'font-semibold text-destructive',
          flagged && 'placeholder:font-sans placeholder:text-xs placeholder:font-medium placeholder:text-foreground',
          confirmed && 'placeholder:text-primary',
        )}
      />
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
