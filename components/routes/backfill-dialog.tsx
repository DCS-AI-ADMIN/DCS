'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { toast } from 'sonner'
import { Loader2, MoveRight, NotebookPen } from 'lucide-react'
import { saveReading } from '@/app/(app)/[yard]/fridge/actions'
import { StatusIcon } from '@/components/status-icon'
import { Button } from '@/components/ui/button'
import { STATUS_LABELS, type ReadingStatus } from '@/lib/fridge-types'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { sanitizeTemp, toggleMinus } from '@/lib/temp-input'
import type { RoutePosition, RouteSlot } from '@/lib/routes'
import { cn } from '@/lib/utils'

const FLAG_STATUSES = ['alarm', 'defrost', 'tripped', 'rotating_plug', 'not_visible'] as const

type BackfillProps = {
  date: string
  slots: RouteSlot[]
  currentSlot: string | null
  onClose: () => void
  onMove?: (pos: RoutePosition) => void
}

export function BackfillDialog({ pos, ...rest }: BackfillProps & { pos: RoutePosition | null }) {
  return (
    <Dialog open={pos != null} onOpenChange={(v) => !v && rest.onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
        {pos && <BackfillForm key={pos.id} pos={pos} {...rest} />}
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
  onMove,
}: BackfillProps & { pos: RoutePosition }) {
  const router = useRouter()
  const readable = slots.filter((s) => !s.forced)
  const [slot, setSlot] = useState(
    readable.some((s) => s.key === currentSlot) ? currentSlot! : (readable[readable.length - 1]?.key ?? ''),
  )
  const isCurrent = slot === currentSlot
  const [text, setText] = useState(
    isCurrent && pos.reading?.value != null ? pos.reading.value.toFixed(1) : '',
  )
  const [status, setStatus] = useState<ReadingStatus>(isCurrent ? (pos.reading?.status ?? 'normal') : 'normal')
  const [saving, setSaving] = useState(false)
  const currentStatus = pos.reading?.status ?? 'normal'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = text.trim()
    let value: number | null = null
    if (trimmed && trimmed !== '-') {
      const n = Number(trimmed)
      if (!Number.isFinite(n) || n < -40 || n > 40) {
        toast.error('溫度要喺 -40 至 40 之間')
        return
      }
      value = Math.round(n * 10) / 10
    }
    if (value === null && status === 'normal') {
      toast.error('請輸入溫度或者揀狀態')
      return
    }
    setSaving(true)
    const res = await saveReading({
      logId: pos.logId,
      date,
      slot,
      value,
      status,
      mutationId: crypto.randomUUID(),
    })
    setSaving(false)
    if (res.error) {
      toast.error(`${pos.containerNo}：${res.error}`)
      return
    }
    const parts = [value !== null ? `${value.toFixed(1)}°C` : null, status !== 'normal' ? STATUS_LABELS[status] : null]
    toast.success(`${pos.containerNo} ${slot} 已後補 ${parts.filter(Boolean).join('・')}`)
    router.refresh()
    onClose()
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="flex flex-wrap items-center gap-2 font-mono">
          後補溫度・{pos.containerNo}
          {currentStatus !== 'normal' && (
            <span className="flex items-center gap-1 rounded-full border bg-muted px-2 py-0.5 font-sans text-xs font-medium">
              <StatusIcon status={currentStatus} className="size-3.5" decorative />
              {STATUS_LABELS[currentStatus]}
            </span>
          )}
        </DialogTitle>
        <DialogDescription>
          {pos.bay} 第 {pos.row} 行 {pos.tier} 樓
          {pos.setPoint !== null && `・Set ${pos.setPoint.toFixed(1)}`}
        </DialogDescription>
      </DialogHeader>

      {pos.remark && (
        <p className="flex items-start gap-1.5 rounded-md bg-muted px-3 py-2 text-sm leading-relaxed">
          <NotebookPen className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-label="備註" />
          <span className="whitespace-pre-wrap break-words">{pos.remark}</span>
        </p>
      )}

      {onMove && (
        <Button type="button" variant="outline" className="self-start" onClick={() => onMove(pos)}>
          <MoveRight className="size-4" aria-hidden="true" />
          移位
        </Button>
      )}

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
                    setStatus(s.key === currentSlot ? currentStatus : 'normal')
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
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => setText(toggleMinus)}
              aria-label="轉換正負號"
              className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md border bg-muted font-mono text-lg font-bold"
            >
              +/-
            </button>
            <div className="flex h-14 flex-1 items-center gap-2 rounded-md border bg-background px-3 focus-within:ring-2 focus-within:ring-ring">
              <input
                autoFocus
                value={text}
                inputMode="decimal"
                autoComplete="off"
                aria-label={`${pos.containerNo} ${slot} 溫度`}
                onChange={(e) => setText(sanitizeTemp(e.target.value))}
                className="w-full min-w-0 bg-transparent text-center font-mono text-2xl font-semibold tabular-nums outline-none"
              />
              <span className="font-mono text-sm text-muted-foreground" aria-hidden="true">
                °C
              </span>
            </div>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">狀態</legend>
            <div className="grid grid-cols-5 gap-1.5">
              {FLAG_STATUSES.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={status === s}
                  onClick={() => setStatus((cur) => (cur === s ? 'normal' : s))}
                  className={cn(
                    'flex flex-col items-center justify-center gap-1 rounded-md border px-1 py-2 text-[11px] leading-tight',
                    status === s ? 'border-primary bg-primary/10 ring-2 ring-primary' : 'bg-card hover:bg-muted',
                  )}
                >
                  <StatusIcon status={s} className="size-4" decorative />
                  {STATUS_LABELS[s]}
                </button>
              ))}
            </div>
          </fieldset>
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
