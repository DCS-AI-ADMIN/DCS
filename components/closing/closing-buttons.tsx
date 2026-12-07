'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Download, Lock, LockOpen } from 'lucide-react'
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
import { EmailPickerDialog } from '@/components/mail/email-picker-dialog'
import {
  finalizeClosing,
  refreshAfterClosing,
  reopenDay,
  type ClosingDispatchItem,
} from '@/app/(app)/[yard]/closing/actions'
import { fmtDate } from '@/lib/dates'
import { saveSheetBundleLocally, type SheetBundleCustomer } from '@/lib/sheet-pdf-export'

export function FinalizeButton({
  yard,
  date,
  disabled,
  includeFuel,
  customers,
}: {
  yard: string
  date: string
  disabled: boolean
  includeFuel: boolean
  customers: SheetBundleCustomer[]
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [mailOpen, setMailOpen] = useState(false)
  const [pending, start] = useTransition()
  const [downloading, startDownload] = useTransition()
  const [dispatches, setDispatches] = useState<ClosingDispatchItem[]>([])
  const [mailNote, setMailNote] = useState<string | null>(null)
  const [nextDate, setNextDate] = useState<string | null>(null)
  const finishing = useRef(false)
  const router = useRouter()

  const downloadBundle = () =>
    startDownload(async () => {
      try {
        const saved = await saveSheetBundleLocally(yard, date, {
          live: false,
          includeFuel,
          customers,
        })
        toast.success(
          saved.mode === 'directory'
            ? `已寫入 ${saved.count} 份到「${saved.folderName}/${saved.folder}」（雪櫃表、客戶雪櫃表${includeFuel ? '、油表' : ''}）`
            : `已下載 ${saved.count} 份（雪櫃表、客戶雪櫃表${includeFuel ? '、油表' : ''}）`,
        )
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '下載失敗')
      }
    })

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
      downloadBundle()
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
              埋數之後呢日嘅雪櫃表{includeFuel ? '同油表' : ''}會鎖定，未抄嘅溫度會自動補上，並開下一日。確認後會一齊下載雪櫃表、
              {includeFuel ? '油表同' : ''}客戶雪櫃表，再列出可寄電郵畀你勾選。員工可以喺最近 7 日內重開修改。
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

      <EmailPickerDialog
        open={mailOpen}
        items={dispatches}
        note={mailNote}
        yard={yard}
        date={date}
        onFinished={() => {
          void finishAndGo(nextDate)
        }}
        extra={
          <Button type="button" variant="outline" size="sm" onClick={downloadBundle} disabled={downloading}>
            <Download className="size-4" aria-hidden="true" />
            {downloading ? '下載中…' : includeFuel ? '再下載雪櫃／油表／客戶表' : '再下載雪櫃／客戶表'}
          </Button>
        }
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
