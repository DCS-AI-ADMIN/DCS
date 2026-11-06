'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { setRouteStatus } from '@/app/(app)/[yard]/routes/actions'

export function PublishButton({
  yard,
  date,
  status,
}: {
  yard: string
  date: string
  status: 'draft' | 'published'
}) {
  const [pending, startTransition] = useTransition()
  const next = status === 'published' ? 'draft' : 'published'

  return (
    <Button
      variant={status === 'published' ? 'outline' : 'default'}
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await setRouteStatus(yard, date, next)
          if (res.error) toast.error(res.error)
          else toast.success(res.ok)
        })
      }
    >
      {status === 'published' ? '改返草稿' : '發佈路線圖'}
    </Button>
  )
}
