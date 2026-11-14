'use client'

import { useTransition } from 'react'
import { toast } from 'sonner'
import { CalendarHeart } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { setDayHoliday } from '@/app/(app)/[yard]/fridge/actions'

export function HolidayToggle({ yard, date, holiday }: { yard: string; date: string; holiday: boolean }) {
  const [pending, startTransition] = useTransition()

  function toggle() {
    startTransition(async () => {
      const res = await setDayHoliday(yard, date, !holiday)
      if (res.error) toast.error(res.error)
      else toast.success(res.ok)
    })
  }

  return (
    <Button
      variant={holiday ? 'default' : 'outline'}
      aria-pressed={holiday}
      disabled={pending}
      onClick={toggle}
      title="假期：首輪 8:30、尾輪 20:30，取消 19:30"
    >
      <CalendarHeart className="size-4 text-destructive" strokeWidth={2.5} aria-hidden="true" />
      {holiday ? '假期' : '設為假期'}
    </Button>
  )
}
