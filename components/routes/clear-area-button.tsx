'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { clearRouteArea } from '@/app/(app)/[yard]/routes/actions'

export function ClearAreaButton({
  yard,
  date,
  bay,
  row,
  count,
  inline = false,
  compact = false,
  onCleared,
}: {
  yard: string
  date: string
  bay: string
  row?: number
  count: number
  /** Confirm in place. Use this inside the entry popup so a second dialog does not open. */
  inline?: boolean
  compact?: boolean
  onCleared?: () => void
}) {
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  if (count <= 0) return null

  const area = row == null ? `${bay} 底` : `${bay} 底第 ${row} 行`
  const label = compact ? (row == null ? '清底' : '清行') : row == null ? '清除此底' : '清除此行'

  function confirm() {
    startTransition(async () => {
      const res = await clearRouteArea({ yard, date, bay, row: row ?? null })
      if (res.error) toast.error(res.error)
      else {
        toast.success(res.ok)
        setOpen(false)
        onCleared?.()
      }
    })
  }

  const trigger = (
    <Button
      type="button"
      variant="destructive"
      size={compact ? 'xs' : 'sm'}
      disabled={pending}
      aria-label={`清除${area} ${count} 個位`}
      onClick={() => setOpen(true)}
    >
      {label}
    </Button>
  )

  if (inline) {
    return open ? (
      <span className="flex flex-wrap items-center gap-1">
        <span className="text-xs text-muted-foreground">清走 {area} {count} 個位？</span>
        <Button type="button" size="xs" variant="destructive" disabled={pending} onClick={confirm}>
          {pending ? '清除緊…' : '確認'}
        </Button>
        <Button type="button" size="xs" variant="outline" disabled={pending} onClick={() => setOpen(false)}>
          取消
        </Button>
      </span>
    ) : (
      trigger
    )
  }

  return (
    <>
      {trigger}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>清除 {area}？</DialogTitle>
            <DialogDescription className="leading-relaxed">
              {count} 個櫃位會清走，櫃返去未擺位。其他位置同已抄嘅溫度唔會受影響，跟住可以即刻重錄。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button variant="destructive" onClick={confirm} disabled={pending}>
              {pending ? '清除緊…' : '確認清除'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
