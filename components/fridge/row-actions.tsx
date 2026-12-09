'use client'

import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { ArrowLeftRight, CalendarDays, LogOut, MoreHorizontal, Trash2, Truck, Undo2, Zap } from 'lucide-react'
import { CrossIcon } from '@/components/broken-mark'
import { BkDialog } from '@/components/fridge/bk'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { changeEntryDate, checkOut, deleteCheckIn, setBroken, setLongRun, undoCheckOut } from '@/app/(app)/[yard]/fridge/actions'
import { fmtDate, fmtTime, hkDateOf, hkNowRounded } from '@/lib/dates'
import { cappedFreezeStop, defaultCheckoutFreezeStop } from '@/lib/fridge-freeze-stop'
import type { ActionResult, FridgeRow } from '@/lib/fridge-types'

export function RowActions({ yard, date, row }: { yard: string; date: string; row: FridgeRow }) {
  const [outOpen, setOutOpen] = useState(false)
  const [entryOpen, setEntryOpen] = useState(false)
  const [bkOpen, setBkOpen] = useState(false)
  const [pending, start] = useTransition()
  const exitedToday = row.exit_date === date
  const canDelete = row.isNewToday && !row.exit_at && row.source === 'check_in' && Object.keys(row.readings).length === 0

  const run = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      const res = await fn()
      if (res.error) toast.error(res.error)
      else if (res.ok) toast.success(res.ok)
    })

  return (
    <>
      <div className="flex items-center gap-0.5">
        {!row.exit_at && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="md:hidden"
            disabled={pending}
            aria-label={`${row.container_no} 離場`}
            onClick={() => setOutOpen(true)}
          >
            <LogOut className="size-4 text-destructive" aria-hidden="true" />
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button variant="ghost" size="icon" disabled={pending} aria-label={`${row.container_no} 操作`} />}
          >
            <MoreHorizontal className="size-4" aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => run(() => setLongRun({ yard, date, logId: row.id, on: !row.long_run }))}>
              <Zap className="size-4 text-info" aria-hidden="true" />
              {row.long_run ? '取消長打' : '設為長打'}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => run(() => setBroken({ yard, date, logId: row.id, on: !row.broken }))}>
              <CrossIcon filled={row.broken} className="size-4 text-destructive" />
              {row.broken ? '取消壞櫃' : '壞櫃'}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setEntryOpen(true)}>
              <CalendarDays className="size-4 text-success" aria-hidden="true" />
              修改入場日期
            </DropdownMenuItem>
            {!row.exit_at && (
              <DropdownMenuItem onClick={() => setBkOpen(true)}>
                <Truck className="size-4 text-accent" aria-hidden="true" />
                {row.bk_at ? '修改 BK' : '設定 BK'}
              </DropdownMenuItem>
            )}
            {exitedToday ? (
              <DropdownMenuItem onClick={() => run(() => undoCheckOut(yard, row.id))}>
                <Undo2 className="size-4" aria-hidden="true" />
                取消離場
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => setOutOpen(true)}>
                <LogOut className="size-4 text-destructive" aria-hidden="true" />
                離場
              </DropdownMenuItem>
            )}
            {canDelete && (
              <DropdownMenuItem
                variant="destructive"
                onClick={() => {
                  if (confirm(`刪除 ${row.container_no} 嘅入場紀錄？`)) run(() => deleteCheckIn(yard, row.id))
                }}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                刪除（入錯）
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <CheckOutDialog yard={yard} date={date} row={row} open={outOpen} onOpenChange={setOutOpen} />
      {entryOpen && <EntryDateDialog yard={yard} date={date} row={row} open={entryOpen} onOpenChange={setEntryOpen} />}
      <BkDialog row={row} open={bkOpen} onOpenChange={setBkOpen} />
    </>
  )
}

function shiftDate(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function EntryDateDialog({
  yard,
  date,
  row,
  open,
  onOpenChange,
}: {
  yard: string
  date: string
  row: FridgeRow
  open: boolean
  onOpenChange: (v: boolean) => void
}) {
  const current = row.declared_entry_date ?? row.entry_date
  const minDate = shiftDate(date, -7)
  const currentTime = fmtTime(row.entry_at)
  const [value, setValue] = useState(current)
  const [time, setTime] = useState(currentTime)
  const currentTransfer = row.entry_label === '過貨'
  const [transfer, setTransfer] = useState(currentTransfer)
  const [askBackfill, setAskBackfill] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  const close = (v: boolean) => {
    if (!v) {
      setValue(current)
      setTime(currentTime)
      setTransfer(currentTransfer)
      setAskBackfill(false)
      setError(null)
    }
    onOpenChange(v)
  }

  const submit = (backfill: boolean) =>
    start(async () => {
      const res = await changeEntryDate({ yard, logId: row.id, date, newDate: value, newTime: time, backfill, transfer })
      if (res.error) {
        setError(res.error)
        setAskBackfill(false)
        return
      }
      toast.success(`${row.container_no} ${res.ok}`)
      close(false)
    })

  const onSave = () => {
    setError(null)
    if (!value || value > date) {
      setError(`入場日期唔可以遲過 ${fmtDate(date)}`)
      return
    }
    if (!time) {
      setError('請填入場時間')
      return
    }
    if (value === current && time === currentTime && transfer === currentTransfer) {
      close(false)
      return
    }
    if (value !== current && value < date && value >= minDate) setAskBackfill(true)
    else submit(false)
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="font-mono">{row.container_no}</DialogTitle>
          <DialogDescription>
            {askBackfill
              ? `是否連同 ${fmtDate(value)} 至昨天的雪櫃表舊紀錄一併修改？`
              : `修改入場日期及時間（現時 ${fmtDate(current)} ${currentTime}）`}
          </DialogDescription>
        </DialogHeader>
        {askBackfill ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm leading-relaxed text-muted-foreground">
              一併修改：已有紀錄會保留已填溫度；未有紀錄嘅日子會自動加返呢隻櫃，所有時段預設填 Set Point
              {row.set_point === null ? '（呢隻櫃未有 Set Point，會留空）' : `（${row.set_point.toFixed(1)}）`}
              ，之後可以再改。
            </p>
            <DialogFooter className="flex-col gap-2 sm:flex-col">
              <Button disabled={pending} onClick={() => submit(true)}>
                {pending ? '處理中…' : '是，一併修改'}
              </Button>
              <Button variant="outline" disabled={pending} onClick={() => submit(false)}>
                否，只由今日起修改
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-[3fr_2fr] gap-3">
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`ed-${row.id}`}>入場日期</Label>
                  <Input
                    id={`ed-${row.id}`}
                    type="date"
                    max={date}
                    value={value}
                    onChange={(e) => setValue(e.target.value)}
                    className="h-11 text-base tabular-nums"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`et-${row.id}`}>入場時間</Label>
                  <Input
                    id={`et-${row.id}`}
                    type="time"
                    step={300}
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="h-11 text-base tabular-nums"
                  />
                </div>
              </div>
              <Button
                type="button"
                variant={transfer ? 'default' : 'outline'}
                aria-pressed={transfer}
                onClick={() => setTransfer((v) => !v)}
                className="h-11 justify-center gap-2 text-base"
              >
                <ArrowLeftRight className="size-4" aria-hidden="true" />
                {transfer ? '過貨（入場時間顯示「過貨」）' : '過貨'}
              </Button>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {`可自由揀日期；${fmtDate(minDate)} 或之後會問係咪一併修改舊紀錄，更早嘅日期只會由今日起修改。`}
              </p>
            </div>
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => close(false)}>
                取消
              </Button>
              <Button type="button" disabled={pending} onClick={onSave}>
                {pending ? '處理中…' : '儲存'}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

function savedFreezeStop(row: FridgeRow, date: string) {
  if (!row.freeze_stop_at || hkDateOf(row.freeze_stop_at) !== date) return null
  return fmtTime(row.freeze_stop_at) || null
}

function CheckOutTimes({
  row,
  date,
  initialExit,
  initialLabel,
  savedStop,
}: {
  row: FridgeRow
  date: string
  initialExit: string
  initialLabel: string
  savedStop: string | null
}) {
  const instant = Boolean(row.instant_freeze_stop)
  const entryTime = fmtTime(row.entry_at)
  const entryDate = hkDateOf(row.entry_at)
  const cappedAtOpen = cappedFreezeStop(entryDate, entryTime, date, initialExit)
  const openLive = instant && (savedStop == null || savedStop === initialExit)
  const openManual =
    savedStop != null && savedStop !== (openLive ? initialExit : cappedAtOpen) ? savedStop : null
  const [exitTime, setExitTime] = useState(initialExit)
  const [live, setLive] = useState(openLive)
  const [manualStop, setManualStop] = useState<string | null>(openManual)
  const [label, setLabel] = useState(initialLabel)
  const isTransfer = label === '過貨'
  const capped = cappedFreezeStop(entryDate, entryTime, date, exitTime)
  const customerDefault = defaultCheckoutFreezeStop({
    instant,
    entryDate,
    entryTime,
    sheetDate: date,
    exitTime,
  })
  const autoStop = live ? exitTime : capped
  const stop = manualStop ?? autoStop
  const diverged = stop !== customerDefault
  const pastEntryClock = Boolean(stop) && stop > entryTime

  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor={`co-t-${row.id}`}>離場時間</Label>
          <Input
            id={`co-t-${row.id}`}
            name="exit_time"
            type="time"
            step={300}
            required
            value={exitTime}
            onChange={(e) => setExitTime(e.target.value)}
            className="h-11 text-base tabular-nums"
          />
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor={`co-l-${row.id}`}>標記（可選）</Label>
          <Input
            id={`co-l-${row.id}`}
            name="exit_label"
            placeholder="例如 過貨"
            maxLength={20}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="h-11 text-base"
          />
        </div>
      </div>
      <Button
        type="button"
        variant={isTransfer ? 'default' : 'outline'}
        aria-pressed={isTransfer}
        onClick={() => setLabel(isTransfer ? '' : '過貨')}
        className="h-11 justify-center gap-2 text-base"
      >
        <ArrowLeftRight className="size-4" aria-hidden="true" />
        {isTransfer ? '過貨（離場標記為「過貨」）' : '過貨'}
      </Button>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={`co-f-${row.id}`}>停凍時間</Label>
          {diverged && (
            <button
              type="button"
              onClick={() => {
                setManualStop(null)
                setLive(instant)
              }}
              className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {`還原預設 ${customerDefault}`}
            </button>
          )}
        </div>
        <div className="flex gap-2">
          <Input
            id={`co-f-${row.id}`}
            type="time"
            step={300}
            value={stop}
            onChange={(e) => {
              setLive(false)
              setManualStop(e.target.value || null)
            }}
            className="h-11 flex-1 text-base tabular-nums"
          />
          <Button
            type="button"
            variant={instant && live ? 'default' : 'outline'}
            aria-pressed={instant ? live : undefined}
            onClick={() => {
              if (instant) {
                setManualStop(null)
                setLive((on) => !on)
                return
              }
              setLive(false)
              setManualStop(hkNowRounded())
            }}
            aria-label={
              instant
                ? live
                  ? '關閉即時停凍，改回按入場時刻（不能超時）'
                  : '開啟即時停凍，停凍跟實離場時間'
                : '停凍時間設為而家（四捨五入至 5 分鐘）'
            }
            className="h-11 px-4 text-base"
          >
            {instant ? '即時停凍' : '即時'}
          </Button>
        </div>
        <input type="hidden" name="freeze_stop_time" value={stop} />
        <p className="text-xs leading-relaxed text-muted-foreground">
          {live && pastEntryClock
            ? `呢個客戶已開即時停凍，停凍跟實離場 ${stop}（遲過入場時刻 ${entryTime}），會按超時停凍計。`
            : live
              ? '呢個客戶已開即時停凍，停凍時間跟實離場時間。'
              : pastEntryClock
                ? `停凍時間 ${stop} 遲過入場時刻 ${entryTime}，會按超時停凍計。`
                : instant && !live && manualStop === null
                  ? `已關閉即時停凍，改回按入場時刻 ${capped} 計，不會超時。`
                : diverged
                  ? '已手動設定停凍時間，會按呢個時間計。'
                  : `預設按入場時刻 ${entryTime} 自動計，不會超時；客人要等車到先停凍，可撳「即時」。`}
        </p>
      </div>
    </>
  )
}

export function CheckOutDialog({
  yard,
  date,
  row,
  open,
  onOpenChange,
  defaultTime,
  defaultLabel,
  edit = false,
}: {
  yard: string
  date: string
  row: FridgeRow
  open: boolean
  onOpenChange: (v: boolean) => void
  defaultTime?: string
  defaultLabel?: string
  edit?: boolean
}) {
  const [state, action, pending] = useActionState<ActionResult, FormData>(checkOut, {})
  const handled = useRef<ActionResult | null>(null)

  useEffect(() => {
    if (state === handled.current) return
    handled.current = state
    if (state.ok) {
      toast.success(`${row.container_no} ${state.ok}`)
      onOpenChange(false)
    }
  }, [state, row.container_no, onOpenChange])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="font-mono">{row.container_no}</DialogTitle>
          <DialogDescription>
            {row.customer_name}・{fmtDate(date)} 離場
          </DialogDescription>
        </DialogHeader>
        {open && (
          <form action={action} className="flex flex-col gap-4" noValidate>
            <input type="hidden" name="yard" value={yard} />
            <input type="hidden" name="log_id" value={row.id} />
            <input type="hidden" name="date" value={date} />
            {edit && <input type="hidden" name="mode" value="edit" />}
            <CheckOutTimes
              row={row}
              date={date}
              initialExit={defaultTime ?? hkNowRounded()}
              initialLabel={edit ? (row.exit_label ?? '') : (defaultLabel ?? '')}
              savedStop={edit ? savedFreezeStop(row, date) : null}
            />
            {state.error && (
              <p role="alert" className="text-sm text-destructive">
                {state.error}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
                取消
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? '處理中…' : edit ? '儲存離場時間' : '確認離場'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
