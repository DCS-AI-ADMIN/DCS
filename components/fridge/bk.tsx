'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { AlarmClock, ArrowLeftRight, Truck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cancelBk, setBk, snoozeBk } from '@/app/(app)/[yard]/fridge/actions'
import { CheckOutDialog } from '@/components/fridge/row-actions'
import { addDays, fmtDate, fmtTime, hkDateOf, hkToday } from '@/lib/dates'
import type { FridgeRow } from '@/lib/fridge-types'
import { cn } from '@/lib/utils'

const TIME_PRESETS = [
  { label: '上午', time: '10:00' },
  { label: '下午', time: '18:00' },
  { label: '晚上', time: '21:00' },
] as const

export function bkLabel(at: string, today = hkToday(), transfer = false) {
  const day = hkDateOf(at)
  const prefix =
    day === today
      ? '今日'
      : day === addDays(today, 1)
        ? '明日'
        : day === addDays(today, -1)
          ? '昨日'
          : fmtDate(day).slice(0, 5)
  return `BK: ${prefix} ${transfer ? '過貨' : fmtTime(at)}`
}

function bkWhen(at: string, transfer = false) {
  return bkLabel(at, undefined, transfer).replace(/^BK: /, '')
}

function Choice({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Button
      type="button"
      variant={active ? 'default' : 'outline'}
      aria-pressed={active}
      onClick={onClick}
      className="h-11 flex-1 flex-col gap-0 px-2 text-sm leading-tight"
    >
      {children}
    </Button>
  )
}

export function BkFields({
  idPrefix,
  day,
  time,
  transfer,
  onDayChange,
  onTimeChange,
  onTransferChange,
  initialCustomDay = false,
  initialCustomTime = false,
}: {
  idPrefix: string
  day: string
  time: string
  transfer: boolean
  onDayChange: (v: string) => void
  onTimeChange: (v: string) => void
  onTransferChange: (v: boolean) => void
  initialCustomDay?: boolean
  initialCustomTime?: boolean
}) {
  const today = hkToday()
  const tomorrow = addDays(today, 1)
  const [customDay, setCustomDay] = useState(initialCustomDay)
  const [customTime, setCustomTime] = useState(initialCustomTime)

  return (
    <>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">類型</legend>
        <div className="flex gap-2">
          <Choice active={!transfer} onClick={() => onTransferChange(false)}>
            走櫃
          </Choice>
          <Choice active={transfer} onClick={() => onTransferChange(true)}>
            <span className="flex items-center gap-1">
              <ArrowLeftRight className="size-4" aria-hidden="true" />
              過貨
            </span>
          </Choice>
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">{transfer ? '過貨日期' : '走櫃日期'}</legend>
        <div className="flex gap-2">
          {[
            { label: '今日', value: today },
            { label: '明日', value: tomorrow },
          ].map((d) => {
            const active = !customDay && day === d.value
            return (
              <Choice
                key={d.label}
                active={active}
                onClick={() => (setCustomDay(false), onDayChange(active ? '' : d.value))}
              >
                {d.label}
              </Choice>
            )
          })}
          <Choice
            active={customDay}
            onClick={() => {
              if (customDay) onDayChange('')
              setCustomDay(!customDay)
            }}
          >
            自選日期
          </Choice>
        </div>
        {customDay && (
          <>
            <Label htmlFor={`${idPrefix}-d`} className="sr-only">
              自選日期
            </Label>
            <Input
              id={`${idPrefix}-d`}
              type="date"
              min={today}
              value={day}
              onChange={(e) => onDayChange(e.target.value)}
              className="h-11 text-base tabular-nums"
            />
          </>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">提示時間</legend>
        <div className="grid grid-cols-4 gap-2">
          {TIME_PRESETS.map((p) => {
            const active = !customTime && time === p.time
            return (
              <Choice
                key={p.time}
                active={active}
                onClick={() => (setCustomTime(false), onTimeChange(active ? '' : p.time))}
              >
                <span>{p.label}</span>
                <span className="font-mono text-xs opacity-80">{p.time}</span>
              </Choice>
            )
          })}
          <Choice
            active={customTime}
            onClick={() => {
              if (customTime) onTimeChange('')
              setCustomTime(!customTime)
            }}
          >
            自訂
          </Choice>
        </div>
        {customTime && (
          <>
            <Label htmlFor={`${idPrefix}-t`} className="sr-only">
              自訂提示時間
            </Label>
            <Input
              id={`${idPrefix}-t`}
              type="time"
              step={300}
              value={time}
              onChange={(e) => onTimeChange(e.target.value)}
              className="h-11 text-base tabular-nums"
            />
          </>
        )}
      </fieldset>
    </>
  )
}

function BkForm({
  idPrefix,
  initialAt,
  initialTransfer = false,
  submitLabel,
  onDone,
  onCancelBk,
  onBack,
  logId,
}: {
  idPrefix: string
  initialAt: string | null
  initialTransfer?: boolean
  submitLabel: string
  onDone: () => void
  onCancelBk?: () => void
  onBack?: () => void
  logId: string
}) {
  const today = hkToday()
  const tomorrow = addDays(today, 1)
  const initialDay = initialAt && hkDateOf(initialAt) >= today ? hkDateOf(initialAt) : ''
  const initialTime = initialAt ? fmtTime(initialAt) : ''
  const [day, setDay] = useState(initialDay)
  const [time, setTime] = useState(initialTime)
  const [transfer, setTransfer] = useState(initialTransfer)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const submit = () => {
    setError(null)
    if (!day) return setError('請揀日期')
    if (day < today) return setError('日期唔可以早過今日')
    if (!time) return setError('請揀提示時間')
    start(async () => {
      const res = await setBk({ logId, date: day, time, transfer })
      if (res.error) return setError(res.error)
      toast.success(res.ok)
      onDone()
    })
  }

  const cancel = () =>
    start(async () => {
      const res = await cancelBk(logId, day || undefined)
      if (res.error) return setError(res.error)
      toast.success(res.ok)
      onCancelBk?.()
    })

  return (
    <div className="flex flex-col gap-5">
      <BkFields
        idPrefix={idPrefix}
        day={day}
        time={time}
        transfer={transfer}
        onDayChange={setDay}
        onTimeChange={setTime}
        onTransferChange={setTransfer}
        initialCustomDay={initialDay !== '' && initialDay !== today && initialDay !== tomorrow}
        initialCustomTime={initialTime !== '' && !TIME_PRESETS.some((p) => p.time === initialTime)}
      />

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <DialogFooter className="gap-2 sm:justify-between">
        {onCancelBk ? (
          <Button type="button" variant="destructive" disabled={pending} onClick={cancel}>
            取消 BK 預約
          </Button>
        ) : onBack ? (
          <Button type="button" variant="ghost" disabled={pending} onClick={onBack}>
            返回
          </Button>
        ) : (
          <span />
        )}
        <Button type="button" disabled={pending} onClick={submit}>
          {pending ? '處理中…' : submitLabel}
        </Button>
      </DialogFooter>
    </div>
  )
}

export function BkDialog({
  row,
  open,
  onOpenChange,
}: {
  row: FridgeRow
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const label = row.bk_at ? bkLabel(row.bk_at, undefined, row.bk_transfer) : null
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="font-mono">{row.container_no}</DialogTitle>
          <DialogDescription>
            {row.bk_at ? `修改 BK 時間（現時 ${label}）` : '設定 BK 走櫃／過貨時間'}
          </DialogDescription>
        </DialogHeader>
        {open && (
          <BkForm
            idPrefix={`bk-${row.id}`}
            logId={row.id}
            initialAt={row.bk_at}
            initialTransfer={row.bk_transfer}
            submitLabel={label ? '儲存' : '設定 BK'}
            onDone={() => onOpenChange(false)}
            onCancelBk={label ? () => onOpenChange(false) : undefined}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

export function BkControl({ row, editable }: { row: FridgeRow; editable: boolean }) {
  const [open, setOpen] = useState(false)
  if (!row.bk_at) return null

  const label = bkLabel(row.bk_at, undefined, row.bk_transfer)
  const Icon = row.bk_transfer ? ArrowLeftRight : Truck
  const badge = (
    <Badge variant="outline" className="gap-1 border-accent bg-accent/10 font-mono text-foreground">
      <Icon className="size-3" aria-hidden="true" />
      {label}
    </Badge>
  )

  if (!editable) return badge

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`修改 ${row.container_no} ${label}`}>
        {badge}
      </button>
      <BkDialog row={row} open={open} onOpenChange={setOpen} />
    </>
  )
}

export function BkReminder({ yard, date, rows }: { yard: string; date: string; rows: FridgeRow[] }) {
  const [now, setNow] = useState<number | null>(null)
  const [handled, setHandled] = useState<Record<string, string>>({})
  const [mode, setMode] = useState<'ask' | 'reschedule'>('ask')
  const [outRow, setOutRow] = useState<FridgeRow | null>(null)
  const [pending, start] = useTransition()
  const notified = useRef<string | null>(null)

  useEffect(() => {
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 15_000)
    return () => clearInterval(id)
  }, [])

  const isToday = now !== null && hkDateOf(new Date(now).toISOString()) === date
  const due = isToday
    ? rows
        .filter(
          (r) =>
            r.bk_remind_at &&
            !r.exit_at &&
            !r.exit_date &&
            Date.parse(r.bk_remind_at) <= now &&
            handled[r.id] !== r.bk_remind_at,
        )
        .sort((a, b) => Date.parse(a.bk_remind_at!) - Date.parse(b.bk_remind_at!))
    : []
  const current = outRow ? null : (due[0] ?? null)
  const key = current ? `${current.id}-${current.bk_remind_at}` : null

  useEffect(() => {
    if (!current || !key || notified.current === key) return
    notified.current = key
    setMode('ask')
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(`BK 走櫃提示：${current.container_no}`, {
        body: `原定 ${current.bk_transfer ? '過貨' : current.bk_at ? fmtTime(current.bk_at) : ''}，請確認係咪已走櫃`,
        tag: `bk-${key}`,
      })
    }
  }, [current, key])

  const markHandled = (row: FridgeRow) =>
    setHandled((h) => ({ ...h, [row.id]: row.bk_remind_at ?? '' }))

  const snooze = (row: FridgeRow) =>
    start(async () => {
      const res = await snoozeBk(row.id, date)
      if (res.error) return void toast.error(res.error)
      markHandled(row)
      toast.info(`${row.container_no} ${res.ok}`)
    })

  const snoozed = current?.bk_at && current.bk_remind_at && current.bk_at !== current.bk_remind_at

  return (
    <>
      <Dialog open={current !== null} onOpenChange={(open) => !open && current && !pending && snooze(current)}>
        <DialogContent className="border-2 border-accent sm:max-w-md">
          {current && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <AlarmClock className="size-5 text-accent" aria-hidden="true" />
                  BK 走櫃提示
                </DialogTitle>
                <DialogDescription className="sr-only">確認呢隻櫃係咪已經走櫃</DialogDescription>
              </DialogHeader>
              <div className="flex flex-col gap-1 rounded-lg bg-muted px-4 py-3">
                <span className="font-mono text-2xl font-bold tracking-wide">{current.container_no}</span>
                <span className="text-sm text-muted-foreground">
                  {current.customer_name}・原定提示{' '}
                  <span className="font-mono font-semibold text-foreground">
                    {current.bk_at ? bkWhen(current.bk_at, current.bk_transfer) : ''}
                  </span>
                  {snoozed && '（已延後）'}
                </span>
              </div>

              {mode === 'ask' ? (
                <>
                  <p className="text-base leading-relaxed">
                    此貨櫃是否已經走櫃？還是已經走櫃但未更新至雪櫃表？
                  </p>
                  <div className="flex flex-col gap-2">
                    <Button
                      className="h-12 text-base"
                      disabled={pending}
                      onClick={() => {
                        markHandled(current)
                        setOutRow(current)
                      }}
                    >
                      已走櫃（立即更新表格）
                    </Button>
                    <Button
                      variant="outline"
                      className="h-12 text-base"
                      disabled={pending}
                      onClick={() => setMode('reschedule')}
                    >
                      未走櫃（重新設定時間）
                    </Button>
                    <Button
                      variant="ghost"
                      className={cn('h-12 text-base')}
                      disabled={pending}
                      onClick={() => snooze(current)}
                    >
                      {pending ? '處理中…' : '稍後再提醒（10 分鐘後）'}
                    </Button>
                  </div>
                </>
              ) : (
                <BkForm
                  key={key}
                  idPrefix={`bk-re-${current.id}`}
                  logId={current.id}
                  initialAt={null}
                  submitLabel="重新設定"
                  onBack={() => setMode('ask')}
                  onDone={() => {
                    markHandled(current)
                    setMode('ask')
                  }}
                />
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {outRow && (
        <CheckOutDialog
          yard={yard}
          date={date}
          row={outRow}
          defaultLabel={outRow.bk_transfer ? '過貨' : undefined}
          open
          onOpenChange={(open) => {
            if (open) return
            const row = outRow
            setOutRow(null)
            setHandled((h) => {
              const { [row.id]: _, ...rest } = h
              return rest
            })
          }}
        />
      )}
    </>
  )
}
