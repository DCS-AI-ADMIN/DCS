'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { buildDayEmailQueue } from '@/app/(app)/[yard]/documents/actions'

export function DispatchQueueButton({ yard, date }: { yard: string; date: string }) {
  const [pending, start] = useTransition()
  const router = useRouter()

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      className="shrink-0"
      onClick={() =>
        start(async () => {
          const res = await buildDayEmailQueue(yard, date)
          if (res.error) toast.error(res.error)
          else {
            toast.success(res.ok ?? '已建立寄件清單')
            router.refresh()
          }
        })
      }
    >
      <Mail className="size-3.5" aria-hidden="true" />
      {pending ? '建立中…' : '建立寄件清單'}
    </Button>
  )
}
