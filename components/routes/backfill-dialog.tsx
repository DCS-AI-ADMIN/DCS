'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { saveReading } from '@/app/(app)/[yard]/fridge/actions'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { toggleMinus } from '@/components/fridge/set-point-cell'
import type { RoutePosition, RouteSlot } from '@/lib/routes'
import { cn } from '@/lib/utils'

export function BackfillDialog({
  pos,
  date,
  slots,
  currentSlot,
  onClose,
}: {
  pos: RoutePosition | null
  date: string
  slots: RouteSlot[]
  currentSlot: string | null
  onClose: () => void
}) {
  return (
    <Dialog open={pos != null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm">
        {pos && <BackfillForm key={pos.id} pos={pos} date={date} slots={slots} currentSlot={currentSlot} onClose={onClose} />}
      </DialogContent>
    </Dialog>
  )
}

function BackfillForm({
  pos,
  date,
  slots,
  currentSlot,
  onClose,
}: {
  pos: RoutePosition
  date: string
  slots: RouteSlot[]
  currentSlot: string | null
  onClose: () => void
}) {
  const router = useRouter()
  const readable = slots.filter((s) => !s.forced)
  const [slot, setSlot] = useState(
    readable.some((s) => s.key === currentSlot) ? currentSlot! : (readable[readable.length - 1]?.key ?? ''),
  )
  const isCurrent = slot === currentSlot
  const [text, setText] = useState(
    isCurrent && pos.reading?.value != null ? pos.reading.value.toFixed(1) : '',
  )
  const [saving, setSaving] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = text.trim()
    const value = Number(trimmed)
    if (!trimmed || trimmed === '-' || !Number.isFinite(value) || value < -40 || value > 40) {
      toast.error('溫度要喺 -40 至 40 之間')
      return
    }
    setSaving(true)
    const res = await saveReading({
      logId: pos.logId,
      date,
      slot,
      value: Math.round(value * 10) / 10,
      status: isCurrent ? (pos.reading?.status ?? 'normal') : 'normal',
      mutationId: crypto.randomUUID(),
    })
    setSaving(false)
    if (res.error) {
      toast.error(`${pos.containerNo}：${res.error}`)
      return
    }
    toast.success(`${pos.containerNo} ${slot} 已後補 ${value.toFixed(1)}°C`)
    router.refresh()
    onClose()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="font-mono">後補溫度・{pos.containerNo}</DialogTitle>
        <DialogDescription>
          {pos.bay} 第 {pos.row} 行 {pos.tier} 樓
          {pos.setPoint !== null && `・Set ${pos.setPoint.toFixed(1)}`}
        </DialogDescription>
      </DialogHeader>

      {readable.length === 0 ? (
        <p className="text-sm text-muted-foreground">呢日冇可抄嘅時段。</p>
      ) : (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">時段</legend>
            <div className="flex flex-wrap gap-2">
              {readable.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  aria-pressed={s.key === slot}
                  onClick={() => {
                    setSlot(s.key)
                    setText(s.key === currentSlot && pos.reading?.value != null ? pos.reading.value.toFixed(1) : '')
                  }}
                  className={cn(
                    'rounded-md border px-3 py-1.5 font-mono text-sm tabular-nums',
                    s.key === slot ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={() => setText(toggleMinus)}
              aria-label="負數"
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border bg-muted font-mono text-2xl font-bold"
            >
              -
            </button>
            <div className="flex h-14 flex-1 items-center gap-2 rounded-md border bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
              <input
                autoFocus
                value={text}
                inputMode="decimal"
                autoComplete="off"
                aria-label={`${pos.containerNo} ${slot} 溫度`}
                onChange={(e) => setText(e.target.value.replace(/[^\d.\-]/g, ''))}
                className="w-full min-w-0 bg-transparent text-center font-mono text-2xl font-semibold tabular-nums outline-none"
              />
              <span className="font-mono text-sm text-muted-foreground" aria-hidden="true">
                °C
              </span>
            </div>
          </div>
        </>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          取消
        </Button>
        <Button type="submit" disabled={saving || readable.length === 0}>
          {saving && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
          儲存
        </Button>
      </DialogFooter>
    </form>
  )
}
