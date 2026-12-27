'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { savePlannedHolidays, type ScheduleFormState } from '@/app/(app)/settings/schedule/actions'

const fieldClass =
  'h-9 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function PlannedHolidayForm({
  yards,
  today,
}: {
  yards: { code: string; name: string }[]
  today: string
}) {
  const [state, action, pending] = useActionState<ScheduleFormState, FormData>(savePlannedHolidays, {})
  const handled = useRef<ScheduleFormState | null>(null)
  const [dates, setDates] = useState<string[]>([today])
  const [selectedYards, setSelectedYards] = useState<string[]>(yards.map((y) => y.code))

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.ok) {
      toast.success(state.ok)
      setDates([today])
    }
    if (state.error) toast.error(state.error)
  }, [state, today])

  function toggleYard(code: string, checked: boolean) {
    setSelectedYards((prev) => (checked ? [...new Set([...prev, code])] : prev.filter((y) => y !== code)))
  }

  return (
    <form action={action} className="flex flex-col gap-5">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">日子</legend>
        <ul className="flex flex-col gap-2">
          {dates.map((date, i) => (
            <li key={i} className="flex items-center gap-2">
              <input
                type="date"
                name="date"
                required
                min={today}
                aria-label={`假期日子 ${i + 1}`}
                value={date}
                onChange={(e) => setDates((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
                className={fieldClass}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={dates.length <= 1}
                onClick={() => setDates((prev) => prev.filter((_, j) => j !== i))}
              >
                <X className="size-4" aria-hidden="true" />
                <span className="sr-only">刪除呢個日子</span>
              </Button>
            </li>
          ))}
        </ul>
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => setDates((prev) => [...prev, today])}>
            <Plus className="size-4" aria-hidden="true" />
            加日子
          </Button>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">場地</legend>
        <p className="text-xs text-muted-foreground">可以只剔一個場，或者 T、K 一齊同步。</p>
        <div className="flex flex-wrap gap-4">
          {yards.map((y) => (
            <Label key={y.code} className="cursor-pointer font-normal">
              <input
                type="checkbox"
                name="yard"
                value={y.code}
                checked={selectedYards.includes(y.code)}
                onChange={(e) => toggleYard(y.code, e.target.checked)}
                className="size-4 accent-primary"
              />
              {y.name}
            </Label>
          ))}
        </div>
      </fieldset>

      <div>
        <Button type="submit" disabled={pending || selectedYards.length === 0}>
          {pending ? '儲存中…' : '設為假期'}
        </Button>
      </div>
    </form>
  )
}
