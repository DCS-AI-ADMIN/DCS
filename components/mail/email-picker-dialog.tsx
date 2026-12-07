'use client'

import { useEffect, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { ClosingEmailPickerBody } from '@/components/closing/closing-email-picker'
import type { ClosingDispatchItem } from '@/app/(app)/[yard]/closing/actions'

/** Same checklist that appears after 埋數. */
export function EmailPickerDialog({
  open,
  items,
  note,
  yard,
  date,
  onFinished,
  finishedLabel = '繼續',
  extra,
}: {
  open: boolean
  items: ClosingDispatchItem[]
  note: string | null
  yard: string
  date: string
  onFinished: () => void
  finishedLabel?: string
  extra?: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [open])

  if (!open) return null

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/50 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="email-picker-title"
    >
      <div className="flex max-h-[85vh] w-full max-w-lg flex-col gap-4 overflow-y-auto rounded-lg border bg-background p-5 shadow-lg">
        <div className="flex flex-col gap-1">
          <h2 id="email-picker-title" className="text-lg font-semibold">
            選擇要寄出嘅電郵
          </h2>
          <p className="text-sm text-muted-foreground">
            {items.length > 0
              ? '預設全部勾選。可按「取消全部」再自行揀；未勾選嘅可稍後喺文件庫寄出。'
              : '而家冇可勾選嘅寄件項目。'}
          </p>
        </div>

        {note && (
          <p className="rounded-md border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground">{note}</p>
        )}

        {extra}

        {items.length > 0 ? (
          <ClosingEmailPickerBody yard={yard} date={date} items={items} onDone={() => onFinished()} />
        ) : (
          <div className="flex justify-end">
            <Button type="button" onClick={onFinished}>
              {finishedLabel}
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
