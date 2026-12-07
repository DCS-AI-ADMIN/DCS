'use client'

import { useEffect, useMemo, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import type { ClosingDispatchItem } from '@/app/(app)/[yard]/closing/actions'
import { sendSelectedClosingEmails } from '@/app/(app)/[yard]/closing/actions'
import {
  DISPATCH_KIND_LABEL,
  expandClosingPickerItems,
} from '@/lib/mail/dispatch-shared'

/** Inline picker body (used inside the 埋數 dialog — not a nested Dialog). */
export function ClosingEmailPickerBody({
  yard,
  date,
  items,
  onDone,
}: {
  yard: string
  date: string
  items: ClosingDispatchItem[]
  onDone: (sent: boolean) => void
}) {
  const [pending, start] = useTransition()
  const displayItems = useMemo(() => expandClosingPickerItems(items), [items])
  const allIds = useMemo(() => displayItems.map((i) => i.id), [displayItems])
  const [selected, setSelected] = useState<Set<string>>(() => new Set(allIds))

  useEffect(() => {
    setSelected(new Set(displayItems.map((i) => i.id)))
  }, [displayItems])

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
      if (res.error) {
        toast.error(res.error)
        return
      }
      toast.success(res.ok ?? '已處理寄件')
      onDone(true)
    })

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={selectAll} disabled={pending}>
          選擇全部
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={clearAll} disabled={pending}>
          取消全部
        </Button>
      </div>

      <ul className="flex max-h-[50vh] flex-col gap-2 overflow-y-auto">
        {displayItems.map((item) => {
          const checked = selected.has(item.id)
          const id = `closing-mail-${item.id}`
          const kindLabel = item.label || DISPATCH_KIND_LABEL[item.kind] || item.kind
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
                  <span className="font-medium">{kindLabel}</span>
                  <span className="truncate font-mono text-xs text-muted-foreground">{item.recipient}</span>
                  <span className="text-xs text-muted-foreground">附件 PDF × {item.pdfCount}</span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            toast.message('已略過今次寄件（清單仍可喺文件庫重寄）')
            onDone(false)
          }}
          disabled={pending}
        >
          略過寄件
        </Button>
        <Button type="button" onClick={sendSelected} disabled={pending || selected.size === 0}>
          {pending ? '寄送中…' : `寄出選取（${selected.size}）`}
        </Button>
      </div>
    </div>
  )
}
