'use client'

import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { updateSetPoint } from '@/app/(app)/[yard]/fridge/actions'
import { sanitizeTemp, toggleMinus } from '@/lib/temp-input'
import { cn } from '@/lib/utils'

const fmt = (v: number | null) => (v === null ? '' : v.toFixed(1))

export function SetPointCell({
  logId,
  containerNo,
  initial,
  disabled,
  inputClassName = 'set-point',
  className,
}: {
  logId: string
  containerNo: string
  initial: number | null
  disabled: boolean
  inputClassName?: string
  className?: string
}) {
  const router = useRouter()
  const [text, setText] = useState(fmt(initial))
  const [focused, setFocused] = useState(false)
  const [saving, setSaving] = useState(false)
  const saved = useRef(initial)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    setText(fmt(initial))
    saved.current = initial
  }, [initial])

  // Native `change` fires on blur after an edit and when tests dispatch it directly.
  const onNativeChange = useEffectEvent((raw: string) => commit(sanitizeTemp(raw)))
  useEffect(() => {
    const el = inputRef.current
    if (!el) return
    const handler = () => onNativeChange(el.value)
    el.addEventListener('change', handler)
    return () => el.removeEventListener('change', handler)
  }, [])

  async function commit(raw: string) {
    if (disabled) return
    const trimmed = raw.trim()
    let next: number | null = null
    if (trimmed && trimmed !== '-') {
      next = Number(trimmed)
      if (!Number.isFinite(next) || next < -40 || next > 40) {
        toast.error('Set Point 要喺 -40 至 40 之間')
        setText(fmt(saved.current))
        return
      }
      next = Math.round(next * 10) / 10
    }
    if (next === saved.current) {
      setText(fmt(next))
      return
    }
    setSaving(true)
    const res = await updateSetPoint(logId, next)
    setSaving(false)
    if (res.error) {
      toast.error(`${containerNo}：${res.error}`)
      setText(fmt(saved.current))
      return
    }
    saved.current = next
    setText(fmt(next))
    toast.success(`${containerNo} Set Point 已改為 ${next === null ? '—' : next.toFixed(1)}`)
    router.refresh()
  }

  return (
    <span className={cn('inline-flex items-center justify-end gap-1', className)}>
      {focused && !disabled && (
        <button
          type="button"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => setText(toggleMinus)}
          disabled={saving}
          aria-label="切換正負號"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-muted font-mono text-xs font-bold"
        >
          +/-
        </button>
      )}
      <input
        ref={inputRef}
        value={text}
        readOnly={disabled}
        disabled={saving}
        inputMode="decimal"
        autoComplete="off"
        placeholder="—"
        aria-label={`${containerNo} Set Point`}
        data-log-id={logId}
        onChange={(e) => setText(sanitizeTemp(e.target.value))}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          } else if (e.key === 'Escape') {
            setText(fmt(saved.current))
            e.currentTarget.blur()
          }
        }}
        className={cn(
          inputClassName,
          'h-8 w-16 rounded-md bg-background px-1 text-center font-mono text-sm tabular-nums outline-none placeholder:text-muted-foreground',
          disabled
            ? 'cursor-default border-transparent bg-transparent'
            : 'border border-dashed hover:border-primary focus-visible:border-solid focus-visible:ring-2 focus-visible:ring-ring',
        )}
      />
      {saving && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />}
    </span>
  )
}
