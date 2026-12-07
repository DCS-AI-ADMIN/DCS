'use client'

import { useRef, useState, useTransition } from 'react'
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
  reopenDay,
  type ClosingDispatchItem,
} from '@/app/(app)/[yard]/closing/actions'
import { fmtDate } from '@/lib/dates'

export function FinalizeButton({ yard, date, disabled }: { yard: string; date: string; disabled: boolean }) {
  const [open, setOpen] = useState(false)
  const [step, setStep] = useState<'confirm' | 'emails'>('confirm')
  const [pending, start] = useTransition()
  const [dispatches, setDispatches] = useState<ClosingDispatchItem[]>([])
  const [mailNote, setMailNote] = useState<string | null>(null)
  const [nextDate, setNextDate] = useState<string | null>(null)
  const finishing = useRef(false)
  const router = useRouter()

  const resetDialog = () => {
    setStep('confirm')
    setDispatches([])
    setMailNote(null)
    setNextDate(null)
    finishing.current = false
  }

  const goNext = (next?: string | null) => {
    if (finishing.current) return
    finishing.current = true
    const target = next ?? nextDate ?? date
    toast.success(`${fmtDate(date)} 已埋數，已開 ${fmtDate(target)}`)
    setOpen(false)
    resetDialog()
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
      // Always show mail step after successful close (list or empty reason)
      if (res.showMailPicker !== false) {
        setStep('emails')
        return
      }
      if (res.mailNote) toast.message(res.mailNote)
      goNext(res.next)
    })

  return (
    <>
      <Button
        onClick={() => {
          resetDialog()
          setOpen(true)
        }}
        disabled={disabled}
        className="shrink-0"
      >
        <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
        確認埋數
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            if (step === 'emails') {
              toast.message('已略過今次寄件（清單仍可喺文件庫重寄）')
              goNext(nextDate)
              return
            }
            setOpen(false)
            resetDialog()
          } else {
            setOpen(true)
          }
        }}
      >
        <DialogContent className={step === 'emails' ? 'max-h-[85vh] overflow-y-auto sm:max-w-lg' : undefined}>
          {step === 'confirm' ? (
            <>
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
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle>選擇要寄出嘅電郵</DialogTitle>
                <DialogDescription>
                  {dispatches.length > 0
                    ? '預設全部勾選。可按「取消全部」再自行揀；未勾選嘅可稍後喺文件庫寄出。'
                    : '而家冇可勾選嘅寄件項目。'}
                </DialogDescription>
              </DialogHeader>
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
                  onDone={() => goNext(nextDate)}
                />
              ) : (
                <DialogFooter>
                  <Button type="button" onClick={() => goNext(nextDate)}>
                    繼續
                  </Button>
                </DialogFooter>
              )}
            </>
          )}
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
