'use client'

import { useState, useTransition } from 'react'
import { toast } from 'sonner'
import { X } from 'lucide-react'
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
import { placeContainer, removePosition } from '@/app/(app)/[yard]/routes/actions'
import type { Bay, LiveContainer, RoutePosition } from '@/lib/routes'
import { cn } from '@/lib/utils'

type Target = { bay: string; row: number; tier: number }

export function RouteBoard({
  yard,
  date,
  bays,
  positions,
  unplaced,
  editable,
}: {
  yard: string
  date: string
  bays: Bay[]
  positions: RoutePosition[]
  unplaced: LiveContainer[]
  editable: boolean
}) {
  const [target, setTarget] = useState<Target | null>(null)
  const [logId, setLogId] = useState('')
  const [pending, startTransition] = useTransition()

  const byCell = new Map(positions.map((p) => [`${p.bay}|${p.row}|${p.tier}`, p]))

  function openCell(t: Target) {
    setLogId(unplaced[0]?.id ?? '')
    setTarget(t)
  }

  function submit() {
    if (!target || !logId) return
    startTransition(async () => {
      const res = await placeContainer({ yard, date, ...target, logId })
      if (res.error) toast.error(res.error)
      else {
        toast.success(res.ok)
        setTarget(null)
      }
    })
  }

  function remove(p: RoutePosition) {
    startTransition(async () => {
      const res = await removePosition(yard, p.id)
      if (res.error) toast.error(res.error)
      else toast.success(`${p.containerNo} ${res.ok}`)
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {bays.map((bay) => {
        const rows = Array.from({ length: bay.rowCount }, (_, i) => bay.rowCount - i)
        const tiers = Array.from({ length: bay.maxTier }, (_, i) => bay.maxTier - i)
        return (
          <section key={bay.code} aria-label={`${bay.code} 底`} className="flex flex-col gap-2 rounded-md border bg-card p-4">
            <h2 className="font-mono text-sm font-semibold">{bay.code}</h2>
            <div className="overflow-x-auto">
              <table className="border-separate border-spacing-1">
                <thead>
                  <tr>
                    <th scope="col" className="w-8" />
                    {rows.map((r) => (
                      <th key={r} scope="col" className="text-xs font-normal text-muted-foreground">
                        {r} 行
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {tiers.map((tier) => (
                    <tr key={tier}>
                      <th scope="row" className="pr-1 text-right text-xs font-normal text-muted-foreground">
                        {tier}樓
                      </th>
                      {rows.map((row) => {
                        const blocked = row === 1 && tier > bay.firstRowMaxTier
                        const pos = byCell.get(`${bay.code}|${row}|${tier}`)
                        return (
                          <td key={row} className="p-0">
                            {blocked ? (
                              <div className="h-14 w-28 rounded-sm bg-muted/50" aria-hidden="true" />
                            ) : pos ? (
                              <div className="relative flex h-14 w-28 flex-col justify-center rounded-sm border border-primary/40 bg-primary/10 px-2">
                                <span className="text-xs text-muted-foreground">#{pos.sequence}</span>
                                <span className="truncate font-mono text-xs font-semibold" title={`${pos.containerNo} ${pos.customer}`}>
                                  {pos.containerNo}
                                </span>
                                {editable && (
                                  <button
                                    type="button"
                                    onClick={() => remove(pos)}
                                    disabled={pending}
                                    className="absolute right-0.5 top-0.5 rounded-sm p-1 text-muted-foreground hover:bg-background hover:text-foreground"
                                    aria-label={`移走 ${pos.containerNo}`}
                                  >
                                    <X className="size-3" aria-hidden="true" />
                                  </button>
                                )}
                              </div>
                            ) : editable && unplaced.length > 0 ? (
                              <button
                                type="button"
                                onClick={() => openCell({ bay: bay.code, row, tier })}
                                className="h-14 w-28 rounded-sm border border-dashed text-xs text-muted-foreground hover:border-primary hover:text-primary"
                                aria-label={`${bay.code} 第 ${row} 行 ${tier} 樓擺櫃`}
                              >
                                ＋
                              </button>
                            ) : (
                              <div className={cn('h-14 w-28 rounded-sm border border-dashed')} aria-hidden="true" />
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )
      })}

      <Dialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>擺櫃</DialogTitle>
            <DialogDescription>
              {target && `${target.bay} 第 ${target.row} 行 ${target.tier} 樓`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="route-log">櫃號</Label>
            <select
              id="route-log"
              value={logId}
              onChange={(e) => setLogId(e.target.value)}
              className="h-11 rounded-md border border-input bg-background px-3 font-mono text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              {unplaced.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.containerNo}　{c.customer}
                </option>
              ))}
            </select>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>
              取消
            </Button>
            <Button onClick={submit} disabled={pending || !logId}>
              {pending ? '擺緊…' : '擺位'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
