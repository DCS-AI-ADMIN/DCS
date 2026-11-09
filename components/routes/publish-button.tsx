'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import { Lock, Pencil } from 'lucide-react'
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
  const locked = status === 'published'

  function apply(next: 'draft' | 'published') {
    startTransition(async () => {
      const res = await setRouteStatus(yard, date, next)
      if (res.error) toast.error(res.error)
      else toast.success(next === 'published' ? '已鎖定路線圖' : '已解鎖，可以修改路線圖')
    })
  }

  return (
    <div role="group" aria-label="路線圖狀態" className="flex items-center gap-2">
      <Button
        variant={locked ? 'outline' : 'default'}
        disabled={pending || !locked}
        aria-pressed={!locked}
        onClick={() => apply('draft')}
      >
        <Pencil className="size-4" aria-hidden="true" />
        修改路線圖
      </Button>
      <Button
        variant={locked ? 'default' : 'outline'}
        disabled={pending || locked}
        aria-pressed={locked}
        onClick={() => apply('published')}
      >
        <Lock className="size-4" aria-hidden="true" />
        鎖定路線圖
      </Button>
    </div>
  )
}
