'use client'

import { useRef, useState } from 'react'
import { toast } from 'sonner'
import { saveRemark } from '@/app/(app)/[yard]/fridge/actions'
import { cn } from '@/lib/utils'

export function RemarkCell({
  logId,
  date,
  initial,
  disabled,
}: {
  logId: string
  date: string
  initial: string
  disabled: boolean
}) {
  const [text, setText] = useState(initial)
  const [saving, setSaving] = useState(false)
  const saved = useRef(initial)

  async function commit() {
    const next = text.trim()
    if (next === saved.current) return
    setSaving(true)
    const res = await saveRemark({ logId, date, remark: next })
    setSaving(false)
    if (res.error) {
      toast.error(`備註：${res.error}`)
      return
    }
    saved.current = next
  }

  return (
    <input
      value={text}
      disabled={disabled}
      maxLength={200}
      aria-label="備註"
      placeholder={disabled ? '' : '備註'}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229) e.currentTarget.blur()
      }}
      className={cn(
        'h-10 w-full min-w-0 rounded-md border bg-background px-2 text-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:border-transparent disabled:bg-transparent',
        saving && 'opacity-70',
      )}
    />
  )
}
