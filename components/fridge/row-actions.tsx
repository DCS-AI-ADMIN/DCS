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
import { fmtDate, hkNowRounded } from '@/lib/dates'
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
            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor={`co-t-${row.id}`}>離場時間</Label>
                <Input
                  id={`co-t-${row.id}`}
                  name="exit_time"
                  type="time"
                  step={300}
                  required
                  defaultValue={defaultTime ?? hkNowRounded()}
                  className="h-11 text-base tabular-nums"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor={`co-l-${row.id}`}>標記（可選）</Label>
                <Input
                  id={`co-l-${row.id}`}
                  name="exit_label"
                  placeholder="例如 過貨"
                  defaultValue={edit ? (row.exit_label ?? '') : undefined}
                  className="h-11 text-base"
                />
              </div>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">停凍時間會按入場時刻自動計，之後可以再改。</p>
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
