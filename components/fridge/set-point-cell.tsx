'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, Pencil } from 'lucide-react'
import { updateSetPoint } from '@/app/(app)/[yard]/fridge/actions'
import { cn } from '@/lib/utils'

export function toggleMinus(text: string) {
  return text.startsWith('-') ? text.slice(1) : `-${text}`
}

export function SetPointCell({
  logId,
  containerNo,
  initial,
  disabled,
  className,
}: {
  logId: string
  containerNo: string
  initial: number | null
  disabled: boolean
  className?: string
}) {
  const router = useRouter()
  const [value, setValue] = useState(initial)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState('')
  const [saving, setSaving] = useState(false)

  if (disabled) {
    return (
      <span className={cn('font-mono text-sm tabular-nums', className)}>{value === null ? '—' : value.toFixed(1)}</span>
    )
  }

  async function commit() {
    const trimmed = text.trim()
    let next: number | null = null
    if (trimmed && trimmed !== '-') {
      next = Number(trimmed)
      if (!Number.isFinite(next) || next < -40 || next > 40) {
        toast.error('Set Point 要喺 -40 至 40 之間')
        return
      }
      next = Math.round(next * 10) / 10
    }
    if (next === value) {
      setEditing(false)
      return
    }
    setSaving(true)
    const res = await updateSetPoint(logId, next)
    setSaving(false)
    if (res.error) {
      toast.error(`${containerNo}：${res.error}`)
      return
    }
    setValue(next)
    setEditing(false)
    toast.success(`${containerNo} Set Point 已改為 ${next === null ? '—' : next.toFixed(1)}`)
    router.refresh()
  }

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => {
          setText(value === null ? '' : value.toFixed(1))
          setEditing(true)
        }}
        aria-label={`修改 ${containerNo} Set Point`}
        className={cn(
          'inline-flex items-center justify-end gap-1 rounded-md border border-dashed px-1.5 py-0.5 font-mono text-sm tabular-nums hover:border-primary hover:text-primary',
          value === null && 'text-muted-foreground',
          className,
        )}
      >
        {value === null ? '—' : value.toFixed(1)}
        <Pencil className="size-3" aria-hidden="true" />
      </button>
    )
  }

  return (
    <span className={cn('inline-flex items-center gap-1', className)}>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setText(toggleMinus)}
        disabled={saving}
        aria-label="負數"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border bg-muted font-mono text-base font-bold"
      >
        -
      </button>
      <input
        autoFocus
        value={text}
        inputMode="decimal"
        autoComplete="off"
        disabled={saving}
        aria-label={`${containerNo} Set Point`}
        onChange={(e) => setText(e.target.value.replace(/[^\d.\-]/g, ''))}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || e.keyCode === 229) return
          if (e.key === 'Enter') {
            e.preventDefault()
            commit()
          } else if (e.key === 'Escape') setEditing(false)
        }}
        className="h-8 w-16 rounded-md border bg-background px-1 text-center font-mono text-sm tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {saving && <Loader2 className="size-3.5 animate-spin text-muted-foreground" aria-hidden="true" />}
    </span>
  )
}
