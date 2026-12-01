'use client'

import { useRef, useState } from 'react'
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
  const saved = useRef(initial)

  async function commit() {
    const next = text.trim()
    if (next === saved.current) return
    setSaving(true)
    const res = await savePo({ yard, date, logId, po: next })
    setSaving(false)
    if (res.error) {
      toast.error(`P.O：${res.error}`)
      return
    }
    saved.current = next
  }

  return (
    <input
      value={text}
      disabled={disabled}
      maxLength={60}
      aria-label="P.O"
      placeholder={disabled ? '' : 'P.O'}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) e.currentTarget.blur()
      }}
      className={cn(
        'min-w-0 rounded-md border bg-background px-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent',
        compact ? 'h-8' : 'h-10 w-full',
        saving && 'opacity-70',
      )}
    />
  )
}
