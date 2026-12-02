'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { sendDayEmails } from '@/app/(app)/[yard]/documents/actions'

export function DispatchSendButton({ yard, date }: { yard: string; date: string }) {
  const [pending, start] = useTransition()
  const router = useRouter()

  return (
    <Button
      type="button"
      size="sm"
      disabled={pending}
      className="shrink-0"
      onClick={() =>
        start(async () => {
          const res = await sendDayEmails(yard, date)
          if (res.error) toast.error(res.error)
          else {
            toast.success(res.ok ?? '已寄出')
            router.refresh()
          }
        })
      }
    >
      <Send className="size-3.5" aria-hidden="true" />
      {pending ? '寄送中…' : '寄出待寄'}
    </Button>
  )
}
