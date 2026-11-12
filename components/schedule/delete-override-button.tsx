'use client'

import { useTransition } from 'react'
import { Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { deleteScheduleOverride } from '@/app/(app)/settings/schedule/actions'

export function DeleteOverrideButton({ yard, date }: { yard: string; date: string }) {
  const [pending, start] = useTransition()
  return (
    <Button
      variant="ghost"
      size="icon"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await deleteScheduleOverride(yard, date)
          if (r.error) toast.error(r.error)
          else toast.success('已還原為預設時段')
        })
      }
    >
      <Trash2 className="size-4" aria-hidden="true" />
      <span className="sr-only">刪除 {date} 設定</span>
    </Button>
  )
}
