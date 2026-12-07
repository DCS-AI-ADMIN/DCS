'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { EmailPickerDialog } from '@/components/mail/email-picker-dialog'
import { openDayEmailPicker } from '@/app/(app)/[yard]/documents/actions'
import type { ClosingDispatchItem } from '@/app/(app)/[yard]/closing/actions'

export function DispatchQueueButton({ yard, date }: { yard: string; date: string }) {
  const [pending, start] = useTransition()
  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<ClosingDispatchItem[]>([])
  const [note, setNote] = useState<string | null>(null)
  const router = useRouter()

  const close = () => {
    setOpen(false)
    router.refresh()
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        className="shrink-0"
        onClick={() =>
          start(async () => {
            const res = await openDayEmailPicker(yard, date)
            if (res.error) {
              toast.error(res.error)
              return
            }
            setItems(res.dispatches ?? [])
            setNote(res.mailNote ?? null)
            setOpen(true)
          })
        }
      >
        <Mail className="size-3.5" aria-hidden="true" />
        {pending ? '建立中…' : '建立寄件清單'}
      </Button>

      <EmailPickerDialog
        open={open}
        items={items}
        note={note}
        yard={yard}
        date={date}
        finishedLabel="關閉"
        onFinished={close}
      />
    </>
  )
}
