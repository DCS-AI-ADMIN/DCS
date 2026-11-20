'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import type { ComponentType } from 'react'
import { CloudRainWind, TriangleAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { CycloneIcon } from '@/components/icons/cyclone-icon'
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

type ReasonIconComponent = ComponentType<{ className?: string; strokeWidth?: number }>

const REASON_ICON: Record<string, { icon: ReasonIconComponent; className: string }> = {
  打風: { icon: CycloneIcon, className: 'text-typhoon' },
  黑雨: { icon: CloudRainWind, className: 'text-black-rain' },
  其他: { icon: TriangleAlert, className: 'text-muted-foreground' },
}

function ReasonIcon({ reason, className }: { reason: string; className?: string }) {
  const meta = REASON_ICON[reason] ?? REASON_ICON['其他']
  const Icon = meta.icon
  return <Icon aria-hidden="true" className={cn('size-4 shrink-0', meta.className, className)} strokeWidth={2.5} />
}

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
      <DialogTrigger
        render={
          <Button
            variant="outline"
            className={cn(active && 'border-destructive text-destructive hover:text-destructive')}
          />
        }
      >
        <ReasonIcon reason={active ? (reason ?? '打風') : '打風'} />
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
                  variant="outline"
                  aria-pressed={why === r}
                  className={cn(why === r && 'border-primary bg-accent ring-2 ring-primary/30')}
                  onClick={() => setWhy(r)}
                >
                  <ReasonIcon reason={r} />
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
