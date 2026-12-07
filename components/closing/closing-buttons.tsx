'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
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
import { ClosingEmailPickerBody } from '@/components/closing/closing-email-picker'
import {
  finalizeClosing,
  refreshAfterClosing,
  reopenDay,
  type ClosingDispatchItem,
} from '@/app/(app)/[yard]/closing/actions'
import { fmtDate } from '@/lib/dates'

export function FinalizeButton({ yard, date, disabled }: { yard: string; date: string; disabled: boolean }) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [mailOpen, setMailOpen] = useState(false)
  const [pending, start] = useTransition()
  const [dispatches, setDispatches] = useState<ClosingDispatchItem[]>([])
  const [mailNote, setMailNote] = useState<string | null>(null)
  const [nextDate, setNextDate] = useState<string | null>(null)
  const finishing = useRef(false)
  const router = useRouter()

  // Prevent background scroll while mail overlay is up
  useEffect(() => {
    if (!mailOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [mailOpen])

  const reset = () => {
    setDispatches([])
    setMailNote(null)
    setNextDate(null)
    finishing.current = false
  }

  const finishAndGo = async (next?: string | null) => {
    if (finishing.current) return
    finishing.current = true
    const target = next ?? nextDate ?? date
    setMailOpen(false)
    setConfirmOpen(false)
    try {
      await refreshAfterClosing(yard)
    } catch {
      // ignore refresh errors
    }
    toast.success(`${fmtDate(date)} 已埋數，已開 ${fmtDate(target)}`)
    reset()
    router.push(`/${yard}/fridge?date=${target}`)
  }

  const confirm = () =>
    start(async () => {
      const res = await finalizeClosing(yard, date)
      if (res.error) {
        toast.error(res.error)
        return
      }
      setNextDate(res.next ?? null)
      setDispatches(res.dispatches ?? [])
      setMailNote(res.mailNote ?? null)
      // Close confirm dialog first, then show a separate overlay (avoids Dialog dismiss race)
      setConfirmOpen(false)
      setMailOpen(true)
    })

  return (
    <>
      <Button
        onClick={() => {
          reset()
          setConfirmOpen(true)
        }}
        disabled={disabled}
        className="shrink-0"
      >
        <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
        確認埋數
      </Button>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>確認埋 {fmtDate(date)} 嘅數？</DialogTitle>
            <DialogDescription>
              埋數之後呢日嘅雪櫃表同油表會鎖定，未抄嘅溫度會自動補上，並開下一日。確認後會列出可寄電郵畀你勾選。只有管理員可以喺最近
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

      {mailOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-4 sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-labelledby="closing-mail-title"
        >
          <div className="flex max-h-[85vh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-lg border bg-background p-5 shadow-lg">
            <div className="flex flex-col gap-1">
              <h2 id="closing-mail-title" className="text-lg font-semibold">
                選擇要寄出嘅電郵
              </h2>
              <p className="text-sm text-muted-foreground">
                {dispatches.length > 0
                  ? '預設全部勾選。可按「取消全部」再自行揀；未勾選嘅可稍後喺文件庫寄出。'
                  : '而家冇可勾選嘅寄件項目。'}
              </p>
            </div>

            {mailNote && (
              <p className="rounded-md border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                {mailNote}
              </p>
            )}

            {dispatches.length > 0 ? (
              <ClosingEmailPickerBody
                yard={yard}
                date={date}
                items={dispatches}
                onDone={() => {
                  void finishAndGo(nextDate)
                }}
              />
            ) : (
              <div className="flex justify-end">
                <Button type="button" onClick={() => void finishAndGo(nextDate)}>
                  繼續
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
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
