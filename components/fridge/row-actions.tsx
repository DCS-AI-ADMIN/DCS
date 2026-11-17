'use client'

import { useActionState, useEffect, useRef, useState, useTransition } from 'react'
import { toast } from 'sonner'
import { LogOut, MoreHorizontal, Trash2, Undo2, Zap } from 'lucide-react'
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
import { checkOut, deleteCheckIn, setLongRun, undoCheckOut } from '@/app/(app)/[yard]/fridge/actions'
import { fmtDate, fmtTime, hkDateOf, hkNowRounded } from '@/lib/dates'
import type { ActionResult, FridgeRow } from '@/lib/fridge-types'

export function RowActions({ yard, date, row }: { yard: string; date: string; row: FridgeRow }) {
  const [outOpen, setOutOpen] = useState(false)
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
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size="icon" disabled={pending} aria-label={`${row.container_no} 操作`} />}
        >
          <MoreHorizontal className="size-4" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={() => run(() => setLongRun({ yard, logId: row.id, on: !row.long_run }))}>
            <Zap className="size-4 text-info" aria-hidden="true" />
            {row.long_run ? '取消長打' : '設為長打'}
          </DropdownMenuItem>
          {exitedToday ? (
            <DropdownMenuItem onClick={() => run(() => undoCheckOut(yard, row.id))}>
              <Undo2 className="size-4" aria-hidden="true" />
              取消離場
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => setOutOpen(true)}>
              <LogOut className="size-4" aria-hidden="true" />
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
      <CheckOutDialog yard={yard} date={date} row={row} open={outOpen} onOpenChange={setOutOpen} />
    </>
  )
}

function defaultFreezeStop(row: FridgeRow, date: string, exitTime: string) {
  const entryTime = fmtTime(row.entry_at)
  if (hkDateOf(row.entry_at) >= date) return entryTime
  return exitTime && exitTime < entryTime ? exitTime : entryTime
}

function CheckOutTimes({
  row,
  date,
  initialExit,
  initialLabel,
}: {
  row: FridgeRow
  date: string
  initialExit: string
  initialLabel: string
}) {
  const [exitTime, setExitTime] = useState(initialExit)
  const [manualStop, setManualStop] = useState<string | null>(null)
  const autoStop = defaultFreezeStop(row, date, exitTime)
  const stop = manualStop ?? autoStop
  const overtime = manualStop !== null && manualStop !== autoStop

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
            defaultValue={initialLabel}
            className="h-11 text-base"
          />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={`co-f-${row.id}`}>停凍時間</Label>
          {overtime && (
            <button
              type="button"
              onClick={() => setManualStop(null)}
              className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {`還原預設 ${autoStop}`}
            </button>
          )}
        </div>
        <Input
          id={`co-f-${row.id}`}
          type="time"
          step={300}
          value={stop}
          onChange={(e) => setManualStop(e.target.value || null)}
          className="h-11 text-base tabular-nums"
        />
        {overtime && <input type="hidden" name="freeze_stop_time" value={manualStop ?? ''} />}
        <p className="text-xs leading-relaxed text-muted-foreground">
          {overtime
            ? '已手動設定停凍時間，會按呢個時間計超時停凍。'
            : `預設按入場時刻 ${fmtTime(row.entry_at)} 自動計；有超時停凍先需要改。`}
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
  edit = false,
}: {
  yard: string
  date: string
  row: FridgeRow
  open: boolean
  onOpenChange: (v: boolean) => void
  defaultTime?: string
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
              initialLabel={edit ? (row.exit_label ?? '') : ''}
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
