'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Plus, X } from 'lucide-react'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { addTempBay, addTempRow, removeTempBay, removeTempRow } from '@/app/(app)/[yard]/routes/actions'
import type { Bay } from '@/lib/routes'
import { cn } from '@/lib/utils'

type Mode = 'row' | 'bay'
const END = '__end__'

export function TempLayoutButton({ yard, bays }: { yard: string; bays: Bay[] }) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('row')
  const [rowBay, setRowBay] = useState(bays[0]?.code ?? '')
  const [code, setCode] = useState('')
  const [rows, setRows] = useState('6')
  const [tiers, setTiers] = useState('4')
  const [after, setAfter] = useState(END)
  const [pending, startTransition] = useTransition()

  const temps = bays.filter((b) => b.isTemporary || b.extraRows > 0)

  function submit() {
    startTransition(async () => {
      const res =
        mode === 'row'
          ? await addTempRow(yard, rowBay)
          : await addTempBay({
              yard,
              code,
              rows: Number(rows),
              maxTier: Number(tiers),
              after: after === END ? null : after,
            })
      if (res.error) toast.error(res.error)
      else {
        toast.success(res.ok)
        setOpen(false)
        setCode('')
      }
    })
  }

  function cancel(b: Bay) {
    startTransition(async () => {
      const res = b.isTemporary ? await removeTempBay(yard, b.code) : await removeTempRow(yard, b.code)
      if (res.error) toast.error(res.error)
      else toast.success(res.ok)
    })
  }

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" />
        臨時加底／加行
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>臨時加底／加行</DialogTitle>
            <DialogDescription className="leading-relaxed">
              臨時位會一直保留，直至嗰個底或者嗰行冇晒櫃，先會自動變返預設。
            </DialogDescription>
          </DialogHeader>

          <div role="radiogroup" aria-label="加乜嘢" className="grid grid-cols-2 gap-1 rounded-lg border bg-muted p-1">
            {(['row', 'bay'] as const).map((m) => (
              <button
                key={m}
                type="button"
                role="radio"
                aria-checked={mode === m}
                onClick={() => setMode(m)}
                className={cn(
                  'rounded-md px-3 py-2 text-sm font-medium transition-colors',
                  mode === m ? 'bg-card text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {m === 'row' ? '加行' : '加底'}
              </button>
            ))}
          </div>

          {mode === 'row' ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="temp-row-bay">邊個底</Label>
              <Select value={rowBay} onValueChange={(v) => v && setRowBay(v)}>
                <SelectTrigger id="temp-row-bay" className="w-full">
                  <SelectValue placeholder="揀底" />
                </SelectTrigger>
                <SelectContent>
                  {bays.map((b) => (
                    <SelectItem key={b.code} value={b.code}>
                      {b.code}（而家 {b.rowCount} 行）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-sm leading-relaxed text-muted-foreground">
                會喺最大行後面加多 1 行。行數越大越早抄，所以新行會排喺呢個底最前。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 flex flex-col gap-2">
                <Label htmlFor="temp-bay-code">底號</Label>
                <Input
                  id="temp-bay-code"
                  value={code}
                  maxLength={6}
                  autoComplete="off"
                  placeholder="例如 T1"
                  onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="temp-bay-rows">行數</Label>
                <Input
                  id="temp-bay-rows"
                  inputMode="numeric"
                  value={rows}
                  onChange={(e) => setRows(e.target.value.replace(/\D/g, '').slice(0, 2))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="temp-bay-tiers">最高樓數</Label>
                <Input
                  id="temp-bay-tiers"
                  inputMode="numeric"
                  value={tiers}
                  onChange={(e) => setTiers(e.target.value.replace(/\D/g, '').slice(0, 1))}
                />
              </div>
              <div className="col-span-2 flex flex-col gap-2">
                <Label htmlFor="temp-bay-after">抄溫次序</Label>
                <Select value={after} onValueChange={(v) => v && setAfter(v)}>
                  <SelectTrigger id="temp-bay-after" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {bays.map((b) => (
                      <SelectItem key={b.code} value={b.code}>
                        排喺 {b.code} 之後
                      </SelectItem>
                    ))}
                    <SelectItem value={END}>排喺最尾</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {temps.length > 0 && (
            <div className="flex flex-col gap-1 rounded-md border bg-muted/50 p-3 text-sm">
              <p className="font-medium">而家嘅臨時位</p>
              <ul className="flex flex-col gap-1.5 leading-relaxed text-muted-foreground">
                {temps.map((b) => (
                  <li key={b.code} className="flex items-center justify-between gap-2">
                    <span>
                      {b.isTemporary
                        ? `${b.code}：臨時底，${b.rowCount} 行`
                        : b.baseRows + 1 === b.rowCount
                          ? `${b.code}：第 ${b.rowCount} 行係臨時`
                          : `${b.code}：第 ${b.baseRows + 1} 至 ${b.rowCount} 行係臨時`}
                    </span>
                    <Button
                      size="sm"
                      variant="outline"
                      className="shrink-0 text-destructive hover:text-destructive"
                      disabled={pending}
                      onClick={() => cancel(b)}
                    >
                      <X aria-hidden="true" />
                      {b.isTemporary ? '取消底' : `取消第 ${b.rowCount} 行`}
                    </Button>
                  </li>
                ))}
              </ul>
              <p className="text-xs leading-relaxed text-muted-foreground">
                要先移走嗰個底／嗰行入面嘅櫃先可以取消。
              </p>
            </div>
          )}

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              取消
            </Button>
            <Button onClick={submit} disabled={pending || (mode === 'bay' ? !code : !rowBay)}>
              {pending ? '處理緊…' : mode === 'row' ? '加 1 行' : '加底'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
