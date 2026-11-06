'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { movePosition, placeContainer, removePosition } from '@/app/(app)/[yard]/routes/actions'
import type { Bay } from '@/lib/routes'

export type MoveTarget = {
  positionId?: string
  logId: string
  containerNo: string
  bay?: string
  row?: number
  tier?: number
}

type Picker = {
  options: { id: string; containerNo: string; customer: string }[]
  value: string
  onChange: (id: string) => void
}

const SELECT =
  'h-11 w-full rounded-md border border-input bg-background px-3 font-mono text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function MoveDialog({
  yard,
  date,
  bays,
  target,
  onClose,
  picker,
}: {
  yard: string
  date: string
  bays: Bay[]
  target: MoveTarget | null
  onClose: () => void
  picker?: Picker
}) {
  return (
    <Dialog open={!!target} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        {target && (
          <MoveForm
            key={target.positionId ?? `${target.bay}|${target.row}|${target.tier}`}
            yard={yard}
            date={date}
            bays={bays}
            target={target}
            onClose={onClose}
            picker={picker}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function MoveForm({
  yard,
  date,
  bays,
  target,
  onClose,
  picker,
}: {
  yard: string
  date: string
  bays: Bay[]
  target: MoveTarget
  onClose: () => void
  picker?: Picker
}) {
  const [bay, setBay] = useState(target.bay ?? bays[0]?.code ?? '')
  const [row, setRow] = useState(target.row ?? 1)
  const [tier, setTier] = useState(target.tier ?? 1)
  const [pending, startTransition] = useTransition()

  const spec = bays.find((b) => b.code === bay)
  const rowCount = spec?.rowCount ?? 1
  const maxTier = spec ? (row === 1 ? Math.min(spec.firstRowMaxTier, spec.maxTier) : spec.maxTier) : 1
  const safeRow = Math.min(row, rowCount)
  const safeTier = Math.min(tier, maxTier)

  function submit() {
    startTransition(async () => {
      const res = target.positionId
        ? await movePosition({ yard, date, id: target.positionId, bay, row: safeRow, tier: safeTier })
        : await placeContainer({ yard, date, bay, row: safeRow, tier: safeTier, logId: target.logId })
      if (res.error) toast.error(res.error)
      else {
        toast.success(`${target.containerNo} ${res.ok}`)
        onClose()
      }
    })
  }

  function remove() {
    if (!target.positionId) return
    startTransition(async () => {
      const res = await removePosition(yard, target.positionId!)
      if (res.error) toast.error(res.error)
      else {
        toast.success(`${target.containerNo} ${res.ok}`)
        onClose()
      }
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="font-mono">{target.containerNo}</DialogTitle>
        <DialogDescription>
          {target.positionId ? `而家喺 ${target.bay} 第 ${target.row} 行 ${target.tier} 樓` : '未擺位，揀一個位置'}
        </DialogDescription>
      </DialogHeader>
      {picker && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="mv-log">櫃號</Label>
          <select
            id="mv-log"
            value={picker.value}
            onChange={(e) => picker.onChange(e.target.value)}
            className={SELECT}
          >
            {picker.options.map((c) => (
              <option key={c.id} value={c.id}>
                {c.containerNo}　{c.customer}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="grid grid-cols-3 gap-3">
        <div className="flex flex-col gap-2">
          <Label htmlFor="mv-bay">底</Label>
          <select id="mv-bay" value={bay} onChange={(e) => setBay(e.target.value)} className={SELECT}>
            {bays.map((b) => (
              <option key={b.code} value={b.code}>
                {b.code}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="mv-row">行</Label>
          <select id="mv-row" value={safeRow} onChange={(e) => setRow(Number(e.target.value))} className={SELECT}>
            {Array.from({ length: rowCount }, (_, i) => rowCount - i).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          <Label htmlFor="mv-tier">樓</Label>
          <select id="mv-tier" value={safeTier} onChange={(e) => setTier(Number(e.target.value))} className={SELECT}>
            {Array.from({ length: maxTier }, (_, i) => i + 1).map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>
      <DialogFooter className="flex-row gap-2 sm:justify-between">
        {target.positionId ? (
          <Button variant="ghost" onClick={remove} disabled={pending} className="text-destructive hover:text-destructive">
            <Trash2 aria-hidden="true" />
            移走
          </Button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Button variant="outline" onClick={onClose}>
            取消
          </Button>
          <Button onClick={submit} disabled={pending || !bay}>
            {pending ? '處理緊…' : target.positionId ? '搬位' : '擺位'}
          </Button>
        </div>
      </DialogFooter>
    </>
  )
}
