'use client'

import { useTransition } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { deletePlannedHoliday } from '@/app/(app)/settings/schedule/actions'

export function DeletePlannedHolidayButton({ yard, date }: { yard: string; date: string }) {
  const [pending, start] = useTransition()
  return (
    <Button
      variant="ghost"
      size="icon"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await deletePlannedHoliday(yard, date)
          if (r.error) toast.error(r.error)
          else toast.success('已取消呢日假期')
        })
      }
    >
      <Trash2 className="size-4" aria-hidden="true" />
      <span className="sr-only">
        刪除 {yard} {date} 假期
      </span>
    </Button>
  )
}
