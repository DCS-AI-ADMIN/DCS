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
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { saveRemark } from '@/app/(app)/[yard]/fridge/actions'

export function RemarkDialog({
  yard,
  date,
  logId,
  containerNo,
  remark,
  open,
  onOpenChange,
  onSaved,
}: {
  yard: string
  date: string
  logId: string
  containerNo: string
  remark: string
  open: boolean
  onOpenChange: (v: boolean) => void
  onSaved?: (remark: string) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="font-mono">{containerNo}</DialogTitle>
          <DialogDescription>備註會同步到內部雪櫃表。</DialogDescription>
        </DialogHeader>
        {open && (
          <RemarkForm
            yard={yard}
            date={date}
            logId={logId}
            initial={remark}
            onDone={(v) => {
              onSaved?.(v)
              onOpenChange(false)
            }}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function RemarkForm({
  yard,
  date,
  logId,
  initial,
  onDone,
  onCancel,
}: {
  yard: string
  date: string
  logId: string
  initial: string
  onDone: (remark: string) => void
  onCancel: () => void
}) {
  const [value, setValue] = useState(initial)
  const [pending, start] = useTransition()
  const id = `remark-${logId}`

  const submit = () =>
    start(async () => {
      const res = await saveRemark({ yard, logId, date, remark: value })
      if (res.error) toast.error(res.error)
      else {
        toast.success(value.trim() ? '備註已儲存' : '備註已清除')
        onDone(value.trim())
      }
    })

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor={id}>備註</Label>
        <Textarea
          id={id}
          value={value}
          maxLength={200}
          rows={3}
          autoFocus
          placeholder="例如 門封漏風、待維修"
          onChange={(e) => setValue(e.target.value)}
          className="text-base"
        />
        <p className="text-right text-xs tabular-nums text-muted-foreground">{value.length}/200</p>
      </div>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onCancel}>
          取消
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? '儲存中…' : '儲存'}
        </Button>
      </DialogFooter>
    </form>
  )
}
