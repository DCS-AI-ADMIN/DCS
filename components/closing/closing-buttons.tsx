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
import { finalizeClosing, reopenDay } from '@/app/(app)/[yard]/closing/actions'
import { fmtDate } from '@/lib/dates'

export function FinalizeButton({ yard, date, disabled }: { yard: string; date: string; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const router = useRouter()

  const confirm = () =>
    start(async () => {
      const res = await finalizeClosing(yard, date)
      if (res.error) {
        toast.error(res.error)
        return
      }
      setOpen(false)
      toast.success(`${fmtDate(date)} 已埋數，已開 ${res.next ? fmtDate(res.next) : '下一日'}`)
      router.push(`/${yard}/fridge?date=${res.next ?? date}`)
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
              埋數之後呢日嘅雪櫃表會鎖定，未抄嘅溫度會自動補上，並開下一日。只有管理員可以重開。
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
      <LockOpen className="size-4" aria-hidden="true" />
      {pending ? '重開中…' : '重開呢日'}
    </Button>
  )
}
