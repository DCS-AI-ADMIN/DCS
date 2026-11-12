'use client'

import { useActionState, useEffect, useRef, useState } from 'react'
import { Plus, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { saveScheduleOverride, type ScheduleFormState } from '@/app/(app)/settings/schedule/actions'

type Status = 'NORMAL' | 'SHORTENED' | 'CLOSED'

const STATUS_OPTIONS: { value: Status; label: string; hint: string }[] = [
  { value: 'NORMAL', label: '正常營業', hint: '照平日時段（可以自訂量溫時間）' },
  { value: 'SHORTENED', label: '縮短營業', hint: '例如 08:00–13:00' },
  { value: 'CLOSED', label: '全日休息', hint: '冇量溫時段' },
]

const fieldClass =
  'h-9 rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function OverrideForm({ yards, today }: { yards: { code: string; name: string }[]; today: string }) {
  const [state, action, pending] = useActionState<ScheduleFormState, FormData>(saveScheduleOverride, {})
  const handled = useRef<ScheduleFormState | null>(null)
  const [status, setStatus] = useState<Status>('SHORTENED')
  const [custom, setCustom] = useState(true)
  const [slots, setSlots] = useState<string[]>(['08:00', '12:00'])
  const [start, setStart] = useState(today)

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.ok) toast.success(state.ok)
    if (state.error) toast.error(state.error)
  }, [state])

  const showSlots = custom && status !== 'CLOSED'

  return (
    <form action={action} className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="so-yard">場</Label>
          <select id="so-yard" name="yard" required className={fieldClass} defaultValue={yards[0]?.code}>
            {yards.map((y) => (
              <option key={y.code} value={y.code}>
                {y.name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="so-start">開始日期</Label>
          <input
            id="so-start"
            name="start"
            type="date"
            required
            className={fieldClass}
            value={start}
            onChange={(e) => setStart(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="so-end">結束日期（可留空）</Label>
          <input id="so-end" name="end" type="date" min={start} className={fieldClass} />
        </div>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">營業狀態</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {STATUS_OPTIONS.map((o) => (
            <label
              key={o.value}
              className="flex cursor-pointer flex-col gap-0.5 rounded-md border p-3 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5"
            >
              <span className="flex items-center gap-2 font-medium">
                <input
                  type="radio"
                  name="status"
                  value={o.value}
                  checked={status === o.value}
                  onChange={() => setStatus(o.value)}
                  className="accent-primary"
                />
                {o.label}
              </span>
              <span className="pl-5 text-xs text-muted-foreground">{o.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {status === 'SHORTENED' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="so-bstart">開工時間</Label>
            <input id="so-bstart" name="business_start" type="time" required defaultValue="08:00" className={fieldClass} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="so-bend">收工時間</Label>
            <input id="so-bend" name="business_end" type="time" required defaultValue="13:00" className={fieldClass} />
          </div>
        </div>
      )}

      {status !== 'CLOSED' && (
        <div className="flex flex-col gap-3 rounded-md border bg-muted/40 p-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              name="custom"
              checked={custom}
              onChange={(e) => setCustom(e.target.checked)}
              className="size-4 accent-primary"
            />
            自訂量溫時段
          </label>
          {showSlots ? (
            <div className="flex flex-col gap-2">
              <ul className="flex flex-wrap gap-2">
                {slots.map((s, i) => (
                  <li key={i} className="flex items-center gap-1">
                    <input
                      type="time"
                      name="slot"
                      required
                      aria-label={`量溫時間 ${i + 1}`}
                      value={s}
                      onChange={(e) => setSlots((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
                      className={fieldClass}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={slots.length <= 1}
                      onClick={() => setSlots((prev) => prev.filter((_, j) => j !== i))}
                    >
                      <X className="size-4" aria-hidden="true" />
                      <span className="sr-only">刪除 {s}</span>
                    </Button>
                  </li>
                ))}
              </ul>
              <div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={slots.length >= 12}
                  onClick={() => setSlots((prev) => [...prev, ''])}
                >
                  <Plus className="size-4" aria-hidden="true" />
                  加時段
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">唔剔就照平日／假期預設時段。</p>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        <Label htmlFor="so-note">備註（會顯示喺雪櫃表）</Label>
        <input id="so-note" name="note" maxLength={200} placeholder="例如：颱風、公眾假期" className={fieldClass} />
      </div>

      <div>
        <Button type="submit" disabled={pending}>
          {pending ? '儲存中…' : '儲存'}
        </Button>
      </div>
    </form>
  )
}
