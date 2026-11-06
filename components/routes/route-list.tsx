'use client'

import { useState } from 'react'
import { MapPin } from 'lucide-react'
import { StatusIcon } from '@/components/status-icon'
import { MoveDialog, type MoveTarget } from '@/components/routes/move-dialog'
import type { Bay, LiveContainer, RoutePosition } from '@/lib/routes'

export function RouteList({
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
  const [target, setTarget] = useState<MoveTarget | null>(null)

  return (
    <div className="flex flex-col gap-4">
      {positions.length > 0 && (
        <section aria-labelledby="route-order-heading" className="flex flex-col gap-2 rounded-lg border bg-card p-4">
          <h2 id="route-order-heading" className="text-base font-semibold">
            巡櫃次序
          </h2>
          <ol className="flex flex-col divide-y">
            {positions.map((p) => (
              <li key={p.id} className="flex items-center gap-3 py-2.5 text-sm">
                <span className="w-7 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                  {p.sequence}
                </span>
                <div className="flex min-w-0 flex-col">
                  <span className="flex items-center gap-1.5 font-mono font-semibold">
                    {p.containerNo}
                    {p.reading && <StatusIcon status={p.reading.status} />}
                  </span>
                  <span className="truncate text-xs text-muted-foreground">{p.customer}</span>
                </div>
                {editable ? (
                  <button
                    type="button"
                    onClick={() =>
                      setTarget({
                        positionId: p.id,
                        logId: p.logId,
                        containerNo: p.containerNo,
                        bay: p.bay,
                        row: p.row,
                        tier: p.tier,
                      })
                    }
                    className="ml-auto flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 font-mono text-xs hover:border-primary hover:text-primary"
                    aria-label={`修改 ${p.containerNo} 位置，而家喺 ${p.bay} 第 ${p.row} 行 ${p.tier} 樓`}
                  >
                    {p.bay}・{p.row}行・{p.tier}樓
                  </button>
                ) : (
                  <span className="ml-auto shrink-0 font-mono text-xs text-muted-foreground">
                    {p.bay}・{p.row}行・{p.tier}樓
                  </span>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      {unplaced.length > 0 && (
        <section aria-labelledby="unplaced-heading" className="flex flex-col gap-2 rounded-lg border border-dashed bg-card p-4">
          <h2 id="unplaced-heading" className="text-base font-semibold">
            未擺位（{unplaced.length}）
          </h2>
          <ul className="flex flex-col divide-y">
            {unplaced.map((c) => (
              <li key={c.id} className="flex items-center gap-3 py-2.5 text-sm">
                <div className="flex min-w-0 flex-col">
                  <span className="font-mono font-semibold">{c.containerNo}</span>
                  <span className="truncate text-xs text-muted-foreground">{c.customer}</span>
                </div>
                {editable && bays.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTarget({ logId: c.id, containerNo: c.containerNo, bay: bays[0].code, row: bays[0].rowCount, tier: 1 })}
                    className="ml-auto flex shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground"
                  >
                    <MapPin className="size-3" aria-hidden="true" />
                    擺位
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <MoveDialog yard={yard} date={date} bays={bays} target={target} onClose={() => setTarget(null)} />
    </div>
  )
}
