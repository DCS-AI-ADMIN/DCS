'use client'

import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { savePo } from '@/app/(app)/[yard]/fridge/actions'
import { cn } from '@/lib/utils'

export function PoCell({
  yard,
  date,
  logId,
  initial,
  disabled,
  compact = false,
}: {
  yard: string
  date: string
  logId: string
  initial: string
  disabled: boolean
  compact?: boolean
}) {
  const [text, setText] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(false)
  const saved = useRef(initial)

  useEffect(() => {
    setText(initial)
    saved.current = initial
    setError(false)
  }, [initial])

  const dirty = text.trim() !== saved.current

  async function commit() {
    const next = text.trim()
    if (next === saved.current) {
      setError(false)
      return
    }
    setSaving(true)
    const res = await savePo({ yard, date, logId, po: next })
    setSaving(false)
    if (res.error) {
      toast.error(`P.O：${res.error}`)
      setError(true)
      return
    }
    saved.current = next
    setText(next)
    setError(false)
  }

  return (
    <input
      value={text}
      disabled={disabled}
      maxLength={60}
      aria-label="P.O"
      aria-invalid={error || undefined}
      placeholder={disabled ? '' : 'P.O'}
      onChange={(e) => {
        setError(false)
        setText(e.target.value)
      }}
      onBlur={() => void commit()}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || e.keyCode === 229) return
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          setText(saved.current)
          setError(false)
          e.currentTarget.blur()
        }
      }}
      className={cn(
        'min-w-0 max-w-full rounded-md border bg-background px-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent',
        compact ? 'h-8 w-full' : 'h-10 w-full',
        saving && 'opacity-70',
        dirty && !error && 'border-amber-500/60',
        error && 'border-destructive',
      )}
    />
  )
}
