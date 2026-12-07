'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { ClosingDispatchItem } from '@/app/(app)/[yard]/closing/actions'
import { sendSelectedClosingEmails } from '@/app/(app)/[yard]/closing/actions'
import type { DispatchKind } from '@/lib/mail/dispatch'

const KIND_LABEL: Record<DispatchKind, string> = {
  internal_bundle: '雪櫃表＋油表',
  customer_sheet: '客戶雪櫃表',
  customer_transfer: '過貨資料',
}

export function ClosingEmailPicker({
  yard,
  date,
  items,
  open,
  onDone,
}: {
  yard: string
  date: string
  items: ClosingDispatchItem[]
  open: boolean
  onDone: () => void
}) {
  const [pending, start] = useTransition()
  const allIds = useMemo(() => items.map((i) => i.id), [items])
  const [selected, setSelected] = useState<Set<string>>(() => new Set(allIds))
  const finished = useRef(false)

  useEffect(() => {
    if (open) {
      finished.current = false
      setSelected(new Set(items.map((i) => i.id)))
    }
  }, [open, items])

  const finish = (skipped: boolean) => {
    if (finished.current) return
    finished.current = true
    if (skipped) toast.message('已略過今次寄件（清單仍可喺文件庫重寄）')
    onDone()
  }

  const selectAll = () => setSelected(new Set(allIds))
  const clearAll = () => setSelected(new Set())

  const toggle = (id: string, checked: boolean) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  const sendSelected = () =>
    start(async () => {
      const ids = [...selected]
      const res = await sendSelectedClosingEmails(yard, date, ids)
      if (res.error) toast.error(res.error)
      else toast.success(res.ok ?? '已處理寄件')
      finish(false)
    })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !pending) finish(true)
      }}
    >
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>選擇要寄出嘅電郵</DialogTitle>
          <DialogDescription>
            預設全部勾選。可按「取消全部」再自行揀要寄嘅文件；未勾選嘅可稍後喺文件庫寄出。
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={selectAll} disabled={pending}>
            選擇全部
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={clearAll} disabled={pending}>
            取消全部
          </Button>
        </div>

        <ul className="flex flex-col gap-2">
          {items.map((item) => {
            const checked = selected.has(item.id)
            const id = `closing-mail-${item.id}`
            return (
              <li key={item.id}>
                <label
                  htmlFor={id}
                  className="flex cursor-pointer items-start gap-3 rounded-md border bg-card px-3 py-2.5 text-sm hover:bg-accent/40"
                >
                  <Checkbox
                    id={id}
                    checked={checked}
                    disabled={pending}
                    onCheckedChange={(v) => toggle(item.id, v === true)}
                    className="mt-0.5"
                  />
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium">{KIND_LABEL[item.kind]}</span>
                    <span className="truncate font-mono text-xs text-muted-foreground">{item.recipient}</span>
                    <span className="text-xs text-muted-foreground">附件 PDF × {item.pdfCount}</span>
                  </span>
                </label>
              </li>
            )
          })}
        </ul>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button type="button" variant="ghost" onClick={() => finish(true)} disabled={pending}>
            略過寄件
          </Button>
          <Button type="button" onClick={sendSelected} disabled={pending || selected.size === 0}>
            {pending ? '寄送中…' : `寄出選取（${selected.size}）`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
