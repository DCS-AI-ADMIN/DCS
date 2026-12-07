'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Lock, LockOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ClosingEmailPicker } from '@/components/closing/closing-email-picker'
import {
  finalizeClosing,
  reopenDay,
  type ClosingDispatchItem,
} from '@/app/(app)/[yard]/closing/actions'
import { fmtDate } from '@/lib/dates'

export function FinalizeButton({ yard, date, disabled }: { yard: string; date: string; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const [mailOpen, setMailOpen] = useState(false)
  const [dispatches, setDispatches] = useState<ClosingDispatchItem[]>([])
  const [nextDate, setNextDate] = useState<string | null>(null)
  const router = useRouter()

  const goNext = (next?: string | null) => {
    const target = next ?? nextDate ?? date
    const nextLabel = fmtDate(target)
    toast.success(`${fmtDate(date)} 已埋數，已開 ${nextLabel}`)
    router.push(`/${yard}/fridge?date=${target}`)
  }

  const confirm = () =>
    start(async () => {
      const res = await finalizeClosing(yard, date)
      if (res.error) {
        toast.error(res.error)
        return
      }
      setOpen(false)
      const list = res.dispatches ?? []
      if (list.length > 0) {
        setDispatches(list)
        setNextDate(res.next ?? null)
        setMailOpen(true)
        return
      }
      goNext(res.next)
    })

  return (
    <>
      <Button onClick={() => setOpen(true)} disabled={disabled} className="shrink-0">
        <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
        確認埋數
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>確認埋 {fmtDate(date)} 嘅數？</DialogTitle>
            <DialogDescription>
              埋數之後呢日嘅雪櫃表同油表會鎖定，未抄嘅溫度會自動補上，並開下一日。之後可勾選要寄出嘅電郵。只有管理員可以喺最近
              7 日內人手重開。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
            <Button onClick={confirm} disabled={pending}>
              {pending ? '埋數中…' : '確認埋數'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ClosingEmailPicker
        yard={yard}
        date={date}
        items={dispatches}
        open={mailOpen}
        onDone={() => {
          setMailOpen(false)
          goNext(nextDate)
        }}
      />
    </>
  )
}

export function ReopenButton({ yard, date }: { yard: string; date: string }) {
  const [pending, start] = useTransition()
  const router = useRouter()

  return (
    <Button
      variant="outline"
      disabled={pending}
      className="shrink-0"
      onClick={() =>
        start(async () => {
          const res = await reopenDay(yard, date)
          if (res.error) toast.error(res.error)
          else {
            toast.success('已重開，可以再改')
            router.refresh()
          }
        })
      }
    >
      <LockOpen className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
      {pending ? '重開中…' : '重開呢日'}
    </Button>
  )
}

export function ClosedBadge({ yard, date, canReopen }: { yard: string; date: string; canReopen: boolean }) {
  const [armed, setArmed] = useState(false)
  const [pending, start] = useTransition()
  const router = useRouter()

  const lockedLabel = (
    <>
      <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
      已埋數
    </>
  )

  if (!canReopen) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-md bg-secondary px-2 py-1 text-sm font-medium text-secondary-foreground">
        {lockedLabel}
      </span>
    )
  }

  if (!armed) {
    return (
      <Button
        variant="secondary"
        size="sm"
        onClick={() => setArmed(true)}
        aria-label="已埋數，按一下顯示重開埋數"
      >
        {lockedLabel}
      </Button>
    )
  }

  const reopen = () =>
    start(async () => {
      const res = await reopenDay(yard, date)
      if (res.error) {
        toast.error(res.error)
        return
      }
      toast.success('已重開埋數，可以再改')
      setArmed(false)
      router.refresh()
    })

  return (
    <span className="inline-flex items-center gap-1">
      <Button variant="outline" size="sm" onClick={reopen} disabled={pending} autoFocus>
        <LockOpen className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
        {pending ? '重開中…' : '重開埋數'}
      </Button>
      <Button variant="ghost" size="sm" onClick={() => setArmed(false)} disabled={pending}>
        取消
      </Button>
    </span>
  )
}
