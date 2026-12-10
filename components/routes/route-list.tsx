'use client'

import { useState } from 'react'
import { NotebookPen, MapPin } from 'lucide-react'
import { StatusIcon } from '@/components/status-icon'
import { MoveDialog, type MoveTarget } from '@/components/routes/move-dialog'
import { BrokenButton, LongRunButton, RemarkButton } from '@/components/routes/container-tools'
import { BrokenMark } from '@/components/broken-mark'
import { LongRunMark } from '@/components/long-run-mark'
import { ScreenshotFill } from '@/components/routes/screenshot-fill'
import { ClearAreaButton } from '@/components/routes/clear-area-button'
import type { Bay, LiveContainer, RoutePosition } from '@/lib/routes'

function RemarkLine({ remark }: { remark: string }) {
  return (
    <span className="flex items-start gap-1 text-xs text-foreground">
      <NotebookPen className="mt-0.5 size-3 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="sr-only">備註：</span>
      <span className="line-clamp-2 text-pretty">{remark}</span>
    </span>
  )
}

export function RouteList({
  yard,
  date,
  bays,
  positions,
  unplaced,
  editable,
  onFocusEntry,
}: {
  yard: string
  date: string
  bays: Bay[]
  positions: RoutePosition[]
  unplaced: LiveContainer[]
  editable: boolean
  onFocusEntry?: (bay: string, row?: number) => void
}) {
  const [target, setTarget] = useState<MoveTarget | null>(null)

  return (
    <div className="flex flex-col gap-4">
      {editable && bays.length > 0 && (positions.length > 0 || unplaced.length > 0) && (
        <ScreenshotFill yard={yard} date={date} bays={bays} positions={positions} unplaced={unplaced} />
      )}
      {positions.length > 0 && (
        <section aria-labelledby="route-order-heading" className="flex flex-col gap-2 rounded-lg border bg-card p-4">
          <h2 id="route-order-heading" className="text-base font-semibold">
            巡櫃次序
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            同一底、同一行夾埋。清除後櫃返去未擺位，可以只重錄嗰一截。
          </p>
          <div className="flex flex-col gap-3">
            {groupWalk(positions).map((group) => (
              <div key={group.bay} className="overflow-hidden rounded-md border">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/40 px-3 py-2">
                  <h3 className="font-mono text-sm font-semibold">
                    {group.bay} 底
                    <span className="ml-2 font-sans text-xs font-normal text-muted-foreground">{group.count} 隻</span>
                  </h3>
                  {editable && (
                    <span className="flex items-center gap-1.5">
                      {onFocusEntry && (
                        <button type="button" className="text-xs font-medium text-primary" onClick={() => onFocusEntry(group.bay)}>
                          錄入此底
                        </button>
                      )}
                      <ClearAreaButton yard={yard} date={date} bay={group.bay} count={group.count} />
                    </span>
                  )}
                </div>
                {group.rows.map((groupRow) => (
                  <div key={groupRow.row}>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-muted/20 px-3 py-1.5">
                      <p className="text-xs text-muted-foreground">第 {groupRow.row} 行</p>
                      {editable && (
                        <span className="flex items-center gap-1.5">
                          {onFocusEntry && (
                            <button
                              type="button"
                              className="text-xs font-medium text-primary"
                              onClick={() => onFocusEntry(group.bay, groupRow.row)}
                            >
                              錄入此行
                            </button>
                          )}
                          <ClearAreaButton
                            yard={yard}
                            date={date}
                            bay={group.bay}
                            row={groupRow.row}
                            count={groupRow.items.length}
                          />
                        </span>
                      )}
                    </div>
                    <ol className="flex flex-col divide-y">
                      {groupRow.items.map((p) => (
                        <li key={p.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
                          <span className="w-7 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">
                            {p.sequence}
                          </span>
                          <div className="flex min-w-0 flex-1 flex-col">
                            <span className="flex items-center gap-1.5 font-mono font-semibold">
                              {p.longRun && <LongRunMark />}
                              {p.broken && <BrokenMark />}
                              {p.containerNo}
                            </span>
                            <span className="flex min-w-0 items-center gap-1">
                              <span className="truncate text-xs text-muted-foreground">{p.customer}</span>
                              {p.reading && p.reading.status !== 'normal' && <StatusIcon status={p.reading.status} />}
                              {editable && (
                                <>
                                  <LongRunButton size="sm" yard={yard} date={date} logId={p.logId} containerNo={p.containerNo} on={p.longRun} />
                                  <BrokenButton size="sm" yard={yard} date={date} logId={p.logId} containerNo={p.containerNo} on={p.broken} />
                                  <RemarkButton size="sm" yard={yard} date={date} logId={p.logId} containerNo={p.containerNo} remark={p.remark} />
                                </>
                              )}
                            </span>
                            {p.remark && <RemarkLine remark={p.remark} />}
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
                              className="flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 font-mono text-xs hover:border-primary hover:text-primary"
                              aria-label={`修改 ${p.containerNo} 位置，而家喺 ${p.bay} 第 ${p.row} 行 ${p.tier} 樓`}
                            >
                              {p.tier}樓
                            </button>
                          ) : (
                            <span className="shrink-0 font-mono text-xs text-muted-foreground">{p.tier}樓</span>
                          )}
                        </li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            ))}
          </div>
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
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex items-center gap-1.5 font-mono font-semibold">
                    {c.longRun && <LongRunMark />}
                    {c.broken && <BrokenMark />}
                    {c.containerNo}
                  </span>
                  <span className="flex min-w-0 items-center gap-1">
                    <span className="truncate text-xs text-muted-foreground">{c.customer}</span>
                    {editable && (
                      <>
                        <LongRunButton size="sm" yard={yard} date={date} logId={c.id} containerNo={c.containerNo} on={c.longRun} />
                        <BrokenButton size="sm" yard={yard} date={date} logId={c.id} containerNo={c.containerNo} on={c.broken} />
                        <RemarkButton size="sm" yard={yard} date={date} logId={c.id} containerNo={c.containerNo} remark={c.remark} />
                      </>
                    )}
                  </span>
                  {c.remark && <RemarkLine remark={c.remark} />}
                </div>
                {editable && bays.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setTarget({ logId: c.id, containerNo: c.containerNo, bay: bays[0].code, row: bays[0].rowCount, tier: 1 })}
                    className="flex shrink-0 items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground"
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

function groupWalk(positions: RoutePosition[]) {
  const groups: { bay: string; count: number; rows: { row: number; items: RoutePosition[] }[] }[] = []
  for (const p of positions) {
    const last = groups[groups.length - 1]
    if (!last || last.bay !== p.bay) groups.push({ bay: p.bay, count: 0, rows: [] })
    const group = groups[groups.length - 1]
    group.count += 1
    const lastRow = group.rows[group.rows.length - 1]
    if (!lastRow || lastRow.row !== p.row) group.rows.push({ row: p.row, items: [] })
    group.rows[group.rows.length - 1].items.push(p)
  }
  return groups
}
