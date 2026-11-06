'use client'

import { useState } from 'react'
import { FolderPen, Plus, Zap } from 'lucide-react'
import { StatusIcon } from '@/components/status-icon'
import { LongRunMark } from '@/components/long-run-mark'
import { MoveDialog, type MoveTarget } from '@/components/routes/move-dialog'
import { cellToneClass } from '@/components/routes/tone'
import { STATUS_LABELS } from '@/lib/fridge-types'
import type { Bay, LiveContainer, RoutePosition } from '@/lib/routes'
import { cn } from '@/lib/utils'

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
  const [target, setTarget] = useState<MoveTarget | null>(null)
  const [placeAt, setPlaceAt] = useState<{ bay: string; row: number; tier: number } | null>(null)
  const byCell = new Map(positions.map((p) => [`${p.bay}|${p.row}|${p.tier}`, p]))

  return (
    <div className="flex flex-col gap-4">
      <Legend />
      {bays.map((bay) => {
        const rows = Array.from({ length: bay.rowCount }, (_, i) => bay.rowCount - i)
        const tiers = Array.from({ length: bay.maxTier }, (_, i) => bay.maxTier - i)
        const count = positions.filter((p) => p.bay === bay.code).length
        return (
          <section key={bay.code} aria-label={`${bay.code} 底`} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <div className="flex items-baseline justify-between">
              <h2 className="font-mono text-base font-bold tracking-wide">{bay.code}</h2>
              <span className="text-xs text-muted-foreground">{count} 隻</span>
            </div>
            <div className="overflow-x-auto pb-1">
              <div className="flex w-max gap-2">
                <div className="flex flex-col gap-1.5 pt-6">
                  {tiers.map((t) => (
                    <span key={t} className="flex h-20 items-center pr-1 text-xs text-muted-foreground">
                      {t}樓
                    </span>
                  ))}
                </div>
                {rows.map((row) => (
                  <div key={row} className="flex flex-col gap-1.5">
                    <span className="h-5 text-center text-xs font-medium text-muted-foreground">{row} 行</span>
                    {tiers.map((tier) => {
                      const blocked = row === 1 && tier > bay.firstRowMaxTier
                      const pos = byCell.get(`${bay.code}|${row}|${tier}`)
                      if (blocked) return <div key={tier} className="h-20 w-28 rounded-md" aria-hidden="true" />
                      if (pos) {
                        const toneClass = cellToneClass(pos.reading, pos.longRun)
                        const status = pos.reading?.status ?? 'normal'
                        const value = pos.reading?.value
                        return (
                          <button
                            key={tier}
                            type="button"
                            disabled={!editable}
                            onClick={() =>
                              setTarget({
                                positionId: pos.id,
                                logId: pos.logId,
                                containerNo: pos.containerNo,
                                bay: pos.bay,
                                row: pos.row,
                                tier: pos.tier,
                              })
                            }
                            aria-label={`${pos.containerNo}，${bay.code} 第 ${row} 行 ${tier} 樓${pos.longRun ? '，長打' : ''}${status !== 'normal' ? `，${STATUS_LABELS[status]}` : ''}${pos.remark ? `，備註：${pos.remark}` : ''}`}
                            className={cn(
                              'relative flex h-20 w-28 flex-col justify-between rounded-md border-2 px-2 py-1 text-left transition-colors enabled:hover:ring-2 enabled:hover:ring-ring',
                              toneClass,
                            )}
                          >
                            <span className="flex items-center justify-between text-[11px] text-muted-foreground">
                              <span className="tabular-nums">#{pos.sequence}</span>
                              {value != null && <span className="font-mono tabular-nums text-foreground">{value.toFixed(1)}</span>}
                            </span>
                            {(status !== 'normal' || pos.longRun || pos.remark) && (
                              <span className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1">
                                {status !== 'normal' && (
                                  <StatusIcon status={status} className="size-5 drop-shadow-sm" decorative />
                                )}
                                {pos.longRun && <Zap className="size-5 fill-info text-info drop-shadow-sm" aria-hidden="true" />}
                                {pos.remark && <FolderPen className="size-5 text-foreground drop-shadow-sm" aria-hidden="true" />}
                              </span>
                            )}
                            <span className="flex flex-col gap-0.5">
                              <span className="flex min-w-0 items-center gap-1">
                                {pos.longRun && <LongRunMark compact />}
                                <span className="truncate font-mono text-xs font-semibold">{pos.containerNo}</span>
                              </span>
                              {pos.remark ? (
                                <span className="flex min-w-0 items-center gap-0.5 text-[10px] leading-3 text-foreground">
                                  <FolderPen className="size-2.5 shrink-0" aria-hidden="true" />
                                  <span className="truncate">{pos.remark}</span>
                                </span>
                              ) : (
                                <span className="h-3" aria-hidden="true" />
                              )}
                            </span>
                          </button>
                        )
                      }
                      return editable && unplaced.length > 0 ? (
                        <button
                          key={tier}
                          type="button"
                          onClick={() => setPlaceAt({ bay: bay.code, row, tier })}
                          className="flex h-20 w-28 items-center justify-center rounded-md border border-dashed text-muted-foreground hover:border-primary hover:text-primary"
                          aria-label={`${bay.code} 第 ${row} 行 ${tier} 樓擺櫃`}
                        >
                          <Plus className="size-4" aria-hidden="true" />
                        </button>
                      ) : (
                        <div key={tier} className="h-20 w-28 rounded-md border border-dashed" aria-hidden="true" />
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </section>
        )
      })}

      <MoveDialog yard={yard} date={date} bays={bays} target={target} onClose={() => setTarget(null)} />
      <PlaceDialog
        yard={yard}
        date={date}
        bays={bays}
        at={placeAt}
        unplaced={unplaced}
        onClose={() => setPlaceAt(null)}
      />
    </div>
  )
}

function Legend() {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground" aria-label="圖例">
      <li className="flex items-center gap-1.5">
        <span className="size-3 rounded-sm border-2 border-primary/50 bg-primary/10" aria-hidden="true" />
        已抄
      </li>
      <li className="flex items-center gap-1.5">
        <span className="size-3 rounded-sm border-2 bg-card" aria-hidden="true" />
        未抄
      </li>
      {(['alarm', 'defrost', 'tripped', 'rotating_plug', 'not_visible'] as const).map((s) => (
        <li key={s} className="flex items-center gap-1.5">
          <StatusIcon status={s} decorative />
          {STATUS_LABELS[s]}
        </li>
      ))}
    </ul>
  )
}

function PlaceDialog({
  yard,
  date,
  bays,
  at,
  unplaced,
  onClose,
}: {
  yard: string
  date: string
  bays: Bay[]
  at: { bay: string; row: number; tier: number } | null
  unplaced: LiveContainer[]
  onClose: () => void
}) {
  const [logId, setLogId] = useState('')
  const picked = unplaced.find((u) => u.id === logId) ?? unplaced[0]
  if (!at) return null
  return (
    <MoveDialog
      yard={yard}
      date={date}
      bays={bays}
      target={picked ? { logId: picked.id, containerNo: picked.containerNo, ...at } : null}
      onClose={() => {
        setLogId('')
        onClose()
      }}
      picker={{ options: unplaced, value: picked?.id ?? '', onChange: setLogId }}
    />
  )
}
