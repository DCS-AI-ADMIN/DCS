'use client'

import { useState } from 'react'
import Link from 'next/link'
import { LayoutGrid, MapPin } from 'lucide-react'
import { ReadingSession } from '@/components/readings/reading-session'
import { type ReadingItem } from '@/components/readings/reading-list'
import { MoveDialog, type MoveTarget } from '@/components/routes/move-dialog'
import { BrokenButton, LongRunButton, RemarkButton } from '@/components/routes/container-tools'
import { boardCellAnchor, readingBayAnchor } from '@/components/routes/anchors'
import { useHashScroll } from '@/components/routes/use-hash-scroll'
import type { Bay, LiveContainer, RoutePosition, RouteSlot } from '@/lib/routes'
import { cn } from '@/lib/utils'

export function RouteReading({
  yard,
  date,
  bays,
  positions,
  unplaced,
  slots,
  slot,
  editable,
  initialView = 'focus',
}: {
  yard: string
  date: string
  bays: Bay[]
  positions: RoutePosition[]
  unplaced: LiveContainer[]
  slots: RouteSlot[]
  slot: string | null
  editable: boolean
  initialView?: 'focus' | 'list'
}) {
  const [target, setTarget] = useState<MoveTarget | null>(null)
  const current = slots.find((s) => s.key === slot)
  const canRead = editable && !!current && !current.forced

  useHashScroll()
  const positionByLog = new Map(positions.map((p) => [p.logId, p]))
  const seenBays = new Set<string>()
  const items: ReadingItem[] = [
    ...positions.map((p) => ({
      anchorId: seenBays.has(p.bay) ? undefined : (seenBays.add(p.bay), readingBayAnchor(p.bay)),
      id: p.logId,
      containerNo: p.containerNo,
      customerName: p.customer,
      setPoint: p.setPoint,
      initial: p.reading,
      location: `#${p.sequence}　${p.bay}・${p.row}行・${p.tier}樓`,
      longRun: p.longRun,
      broken: p.broken,
      remark: p.remark,
    })),
    ...unplaced.map((c) => ({
      id: c.id,
      containerNo: c.containerNo,
      customerName: c.customer,
      setPoint: c.setPoint,
      initial: c.reading,
      location: '未擺位',
      longRun: c.longRun,
      broken: c.broken,
      remark: c.remark,
    })),
  ]

  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="抄溫時段" className="flex min-w-0 gap-2 overflow-x-auto pb-1">
        {slots.map((s) => (
          <Link
            key={s.key}
            href={`/${yard}/routes?date=${date}&tab=reading&slot=${s.key}`}
            aria-current={s.key === slot ? 'true' : undefined}
            className={cn(
              'shrink-0 rounded-md border px-3 py-2 font-mono text-sm tabular-nums',
              s.key === slot ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
              s.forced && 'text-muted-foreground',
            )}
          >
            {s.label}
          </Link>
        ))}
      </nav>

      {!slot ? (
        <p className="rounded-md border bg-card p-6 text-sm text-muted-foreground">呢日未有抄溫時段。</p>
      ) : items.length === 0 ? (
        <p className="rounded-md border bg-card p-6 text-sm text-muted-foreground">呢日冇在場櫃。</p>
      ) : (
        <ReadingSession
          key={slot}
          date={date}
          slot={slot}
          items={items}
          editable={canRead}
          canEditSetPoint={editable}
          initialView={initialView}
          renderActions={
            editable
              ? (item) => {
                  const p = positionByLog.get(item.id)
                  return (
                    <div className="flex items-center">
                    <LongRunButton yard={yard} date={date} logId={item.id} containerNo={item.containerNo} on={!!item.longRun} />
                    <BrokenButton yard={yard} date={date} logId={item.id} containerNo={item.containerNo} on={!!item.broken} />
                    <RemarkButton yard={yard} date={date} logId={item.id} containerNo={item.containerNo} remark={item.remark ?? ''} />
                    <button
                      type="button"
                      onClick={() =>
                        setTarget(
                          p
                            ? { positionId: p.id, logId: p.logId, containerNo: p.containerNo, bay: p.bay, row: p.row, tier: p.tier }
                            : { logId: item.id, containerNo: item.containerNo, bay: bays[0]?.code, row: bays[0]?.rowCount, tier: 1 },
                        )
                      }
                      className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-primary"
                      aria-label={`修改 ${item.containerNo} 位置`}
                    >
                      <MapPin className="size-4" aria-hidden="true" />
                    </button>
                    {p && (
                      <Link
                        href={`/${yard}/routes?date=${date}&tab=board${slot ? `&slot=${slot}` : ''}#${boardCellAnchor(p.logId)}`}
                        className="flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-primary"
                        aria-label={`喺視覺圖睇 ${item.containerNo}`}
                        title="視覺圖"
                      >
                        <LayoutGrid className="size-4" aria-hidden="true" />
                      </Link>
                    )}
                    </div>
                  )
                }
              : undefined
          }
        />
      )}

      <MoveDialog yard={yard} date={date} bays={bays} target={target} onClose={() => setTarget(null)} />
    </div>
  )
}
