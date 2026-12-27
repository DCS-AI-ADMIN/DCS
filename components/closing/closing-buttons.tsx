'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Download, Lock, LockOpen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { finalizeClosing, reopenDay, type ClosingDispatchItem } from '@/app/(app)/[yard]/closing/actions'
import { fmtDate } from '@/lib/dates'
import type { OperatorOption } from '@/lib/fridge-types'
import { saveSheetBundleLocally, type SheetBundleCustomer } from '@/lib/sheet-pdf-export'

export function FinalizeButton({
  yard,
  date,
  disabled,
  includeFuel,
  customers,
  operators,
  operatorId,
  operatorName,
  mailItems,
}: {
  yard: string
  date: string
  disabled: boolean
  includeFuel: boolean
  customers: SheetBundleCustomer[]
  operators: OperatorOption[]
  operatorId: string | null
  operatorName: string | null
  mailItems: ClosingDispatchItem[]
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [pending, start] = useTransition()
  const [downloading, startDownload] = useTransition()
  const [pickedOperator, setPickedOperator] = useState(operatorId)
  const allMailIds = useMemo(() => mailItems.map((i) => i.id), [mailItems])
  const [selectedMail, setSelectedMail] = useState<Set<string>>(() => new Set(allMailIds))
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

  const openDialog = () => {
    setPickedOperator(operatorId)
    setSelectedMail(new Set(allMailIds))
    setConfirmOpen(true)
  }

  const confirm = () =>
    start(async () => {
      if (!pickedOperator) {
        toast.error('請先揀使用者')
        return
      }
      const res = await finalizeClosing(yard, date, {
        operatorId: pickedOperator,
        mailKeys: [...selectedMail],
      })
      if (res.error) {
        toast.error(res.error)
        return
      }
      setConfirmOpen(false)
      downloadBundle()
      toast.success(
        `${fmtDate(date)} 已埋數，已開 ${fmtDate(res.next ?? date)}${res.mailNote ? `。${res.mailNote}` : ''}`,
      )
      router.push(`/${yard}/fridge?date=${res.next ?? date}`)
    })

  const operatorItems = operators.map((o) => ({ value: o.id, label: o.name }))
  const knownOperator = pickedOperator && operators.some((o) => o.id === pickedOperator)

  return (
    <>
      <Button onClick={openDialog} disabled={disabled} className="shrink-0">
        <Lock className="size-4 text-lock" strokeWidth={2.5} aria-hidden="true" />
        埋數
      </Button>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>要埋 {fmtDate(date)} 嘅數？</DialogTitle>
            <DialogDescription>
              確認一次就會鎖定雪櫃表{includeFuel ? '同油表' : ''}、補上未抄溫度，並開下一日。請揀使用者，同決定要寄邊啲電郵。
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor={`closing-operator-${yard}-${date}`} className="text-sm font-medium">
                使用者
              </label>
              <Select
                items={operatorItems}
                value={knownOperator ? pickedOperator : null}
                onValueChange={(value) => setPickedOperator(value ?? null)}
              >
                <SelectTrigger id={`closing-operator-${yard}-${date}`} className="w-full">
                  <SelectValue placeholder={operatorName ?? '揀使用者'} />
                </SelectTrigger>
                <SelectContent>
                  {operators.map((o) => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-medium">發電郵</p>
                {mailItems.length > 0 && (
                  <div className="flex gap-2">
                    <Button type="button" variant="secondary" size="sm" onClick={() => setSelectedMail(new Set(allMailIds))}>
                      全部
                    </Button>
                    <Button type="button" variant="outline" size="sm" onClick={() => setSelectedMail(new Set())}>
                      唔寄
                    </Button>
                  </div>
                )}
              </div>
              {mailItems.length === 0 ? (
                <p className="text-sm text-muted-foreground">而家冇可寄電郵。</p>
              ) : (
                <ul className="flex max-h-48 flex-col gap-2 overflow-y-auto">
                  {mailItems.map((item) => {
                    const checked = selectedMail.has(item.id)
                    const id = `closing-mail-${item.id}`
                    return (
                      <li key={item.id}>
                        <label
                          htmlFor={id}
                          className="flex cursor-pointer items-start gap-3 rounded-md border bg-card px-3 py-2 text-sm"
                        >
                          <Checkbox
                            id={id}
                            checked={checked}
                            onCheckedChange={(v) => {
                              setSelectedMail((prev) => {
                                const next = new Set(prev)
                                if (v === true) next.add(item.id)
                                else next.delete(item.id)
                                return next
                              })
                            }}
                            className="mt-0.5"
                          />
                          <span className="flex min-w-0 flex-col">
                            <span className="font-medium">{item.label}</span>
                            <span className="truncate font-mono text-xs text-muted-foreground">{item.recipient}</span>
                          </span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>

          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>取消</DialogClose>
            <Button type="button" variant="outline" onClick={downloadBundle} disabled={downloading || pending}>
              <Download className="size-4" aria-hidden="true" />
              {downloading ? '下載中…' : '先下載'}
            </Button>
            <Button onClick={confirm} disabled={pending || !pickedOperator}>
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
