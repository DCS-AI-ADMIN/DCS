'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { CloudLightning } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { setEarlyClose } from '@/app/(app)/[yard]/fridge/actions'

const REASONS = ['打風', '黑雨', '其他']

export function EarlyCloseDialog({
  yard,
  date,
  closeAt,
  reason,
}: {
  yard: string
  date: string
  closeAt: string | null
  reason: string | null
}) {
  const [open, setOpen] = useState(false)
  const [time, setTime] = useState(closeAt?.slice(0, 5) ?? '')
  const [why, setWhy] = useState(reason ?? '打風')
  const [pending, startTransition] = useTransition()
  const active = Boolean(closeAt)

  function submit(value: string | null) {
    startTransition(async () => {
      const res = await setEarlyClose(yard, date, value, why)
      if (res.error) {
        toast.error(res.error)
        return
      }
      toast.success(res.ok)
      setOpen(false)
    })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant={active ? 'destructive' : 'outline'} />}>
        <CloudLightning className="size-4" aria-hidden="true" />
        {active ? `${reason ?? '打風'} ${closeAt?.slice(0, 5)} 收工` : '打風收工'}
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>提早收工</DialogTitle>
          <DialogDescription className="text-pretty">
            設定今日營業至幾點，之後嘅溫度時段會即時移除。如果之後嘅時段已經有溫度紀錄，就唔可以設定。
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!time) {
              toast.error('請輸入收工時間')
              return
            }
            submit(time)
          }}
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="early-close-time">營業至</Label>
            <Input
              id="early-close-time"
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className="font-mono"
              required
            />
          </div>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">原因</legend>
            <div className="flex flex-wrap gap-2">
              {REASONS.map((r) => (
                <Button
                  key={r}
                  type="button"
                  size="sm"
                  variant={why === r ? 'default' : 'outline'}
                  aria-pressed={why === r}
                  onClick={() => setWhy(r)}
                >
                  {r}
                </Button>
              ))}
            </div>
          </fieldset>
          <DialogFooter className="gap-2">
            {active && (
              <Button type="button" variant="outline" disabled={pending} onClick={() => submit(null)}>
                取消提早收工
              </Button>
            )}
            <Button type="submit" disabled={pending}>
              {pending ? '處理中…' : '確認'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
