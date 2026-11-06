'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Eraser } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { clearRoute } from '@/app/(app)/[yard]/routes/actions'
import { fmtDate } from '@/lib/dates'

export function ClearRouteButton({ yard, date, count }: { yard: string; date: string; count: number }) {
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  function confirm() {
    startTransition(async () => {
      const res = await clearRoute(yard, date)
      if (res.error) toast.error(res.error)
      else {
        toast.success(res.ok)
        setOpen(false)
      }
    })
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Eraser aria-hidden="true" />
        一鍵清除
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>清除成個路線圖？</DialogTitle>
            <DialogDescription className="leading-relaxed">
              {fmtDate(date)} 嘅 {count} 個櫃位會全部清走，方便大執位後由頭輸入。已抄嘅溫度唔會受影響。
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
