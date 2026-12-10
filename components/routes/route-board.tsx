'use client'

import { useState } from 'react'
import Link from 'next/link'
import { NotebookPen, Plus, Thermometer } from 'lucide-react'
import { boardCellAnchor, readingBayAnchor } from '@/components/routes/anchors'
import { useHashScroll } from '@/components/routes/use-hash-scroll'
import { BackfillDialog } from '@/components/routes/backfill-dialog'
import { StatusIcon } from '@/components/status-icon'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { BrokenMark, CrossIcon } from '@/components/broken-mark'
import { LongRunMark } from '@/components/long-run-mark'
import { MoveDialog, type MoveTarget } from '@/components/routes/move-dialog'
import { ClearAreaButton } from '@/components/routes/clear-area-button'
import { routeEntryHref } from '@/components/routes/entry-href'
import { cellToneClass } from '@/components/routes/tone'
import { STATUS_LABELS } from '@/lib/fridge-types'
import type { Bay, LiveContainer, RoutePosition, RouteSlot } from '@/lib/routes'
import { cn } from '@/lib/utils'

export function RouteBoard({
  yard,
  date,
  bays,
  positions,
  unplaced,
  slots,
  slot,
  editable,
}: {
  yard: string
  date: string
  bays: Bay[]
  positions: RoutePosition[]
  unplaced: LiveContainer[]
  slots: RouteSlot[]
  slot: string | null
  editable: boolean
}) {
  const [target, setTarget] = useState<MoveTarget | null>(null)
  const [backfill, setBackfill] = useState<RoutePosition | null>(null)
  const [placeAt, setPlaceAt] = useState<{ bay: string; row: number; tier: number } | null>(null)
  const [viewing, setViewing] = useState<RoutePosition | null>(null)
  useHashScroll(CELL_SCROLL)
  const byCell = new Map(positions.map((p) => [`${p.bay}|${p.row}|${p.tier}`, p]))

  return (
    <div className="flex flex-col gap-4">
      {slots.length > 0 && (
        <nav aria-label="覆查時段" className="flex flex-col gap-2">
          <span className="text-sm font-medium">覆查時段</span>
          <div className="flex flex-wrap gap-2">
            {slots.map((s) => (
              <Link
                key={s.key}
                href={`/${yard}/routes?date=${date}&tab=board&slot=${s.key}`}
                aria-current={s.key === slot ? 'true' : undefined}
                className={cn(
                  'rounded-md border px-3 py-1.5 font-mono text-sm tabular-nums',
                  s.key === slot ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted',
                )}
              >
                {s.label}
              </Link>
            ))}
          </div>
        </nav>
      )}
      <Legend />
      {bays.map((bay) => {
        const rows = Array.from({ length: bay.rowCount }, (_, i) => bay.rowCount - i)
        const tiers = Array.from({ length: bay.maxTier }, (_, i) => bay.maxTier - i)
        const count = positions.filter((p) => p.bay === bay.code).length
        return (
          <section key={bay.code} aria-label={`${bay.code} 底`} className="flex flex-col gap-3 rounded-lg border bg-card p-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <h2 className="font-mono text-base font-bold tracking-wide">
                  {count > 0 ? (
                    <Link
                      href={`/${yard}/routes?date=${date}&tab=reading&view=list${slot ? `&slot=${slot}` : ''}#${readingBayAnchor(bay.code)}`}
                      className="rounded-sm underline decoration-dotted underline-offset-4 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      aria-label={`去抄溫度清單，${bay.code} 底第一隻`}
                    >
                      {bay.code}
                    </Link>
                  ) : (
                    bay.code
                  )}
                </h2>
                <BayStatusCounts positions={positions.filter((p) => p.bay === bay.code)} />
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {editable && (
                  <Link href={routeEntryHref(yard, date, bay.code)} className="text-xs font-medium text-primary">
                    列表錄入
                  </Link>
                )}
                {editable && <ClearAreaButton yard={yard} date={date} bay={bay.code} count={count} />}
                <span className="text-xs text-muted-foreground">{count} 隻</span>
              </div>
            </div>
            <div className="overflow-x-auto pb-1">
              <div className="flex w-max gap-2">
                <div className={cn('flex flex-col gap-1', editable ? 'pt-11' : 'pt-5')}>
                  {tiers.map((t) => (
                    <span key={t} className="flex h-16 items-center pr-1 text-xs text-muted-foreground">
                      {t}樓
                    </span>
                  ))}
                </div>
                {rows.map((row) => (
                  <div key={row} className="flex flex-col gap-1">
                    <div
                      className={cn(
                        'flex flex-col items-center justify-end gap-0.5',
                        editable ? 'h-11' : 'h-5',
                      )}
                    >
                      <span className="text-center text-xs font-medium leading-none text-muted-foreground">{row} 行</span>
                      {editable && (
                        <span className="flex items-center gap-1.5">
                          <Link
                            href={routeEntryHref(yard, date, bay.code, row)}
                            className="text-[10px] leading-none text-primary"
                          >
                            錄入
                          </Link>
                          <ClearAreaButton
                            compact
                            yard={yard}
                            date={date}
                            bay={bay.code}
                            row={row}
                            count={positions.filter((p) => p.bay === bay.code && p.row === row).length}
                          />
                        </span>
                      )}
                    </div>
                    {tiers.map((tier) => {
                      const blocked = row === 1 && tier > bay.firstRowMaxTier
                      const pos = byCell.get(`${bay.code}|${row}|${tier}`)
                      if (blocked) return <div key={tier} className="h-16 w-24 rounded-md" aria-hidden="true" />
                      if (pos) {
                        const toneClass = cellToneClass(pos.reading, pos.longRun, pos.broken)
                        const status = pos.reading?.status ?? 'normal'
                        const value = pos.reading?.value
                        return (
                          <button
                            key={tier}
                            id={boardCellAnchor(pos.logId)}
                            type="button"
                            disabled={!editable && !pos.remark}
                            onClick={() => (editable ? setBackfill(pos) : setViewing(pos))}
                            aria-label={`${pos.containerNo}，${bay.code} 第 ${row} 行 ${tier} 樓${pos.longRun ? '，長打' : ''}${pos.broken ? '，壞櫃' : ''}${status !== 'normal' ? `，${STATUS_LABELS[status]}` : ''}${pos.remark ? `，備註：${pos.remark}` : ''}`}
                            className={cn(
                              'relative flex h-16 w-24 flex-col justify-center gap-1 rounded-md border-2 px-2 py-1 text-left transition-colors enabled:hover:ring-2 enabled:hover:ring-ring target:ring-4 target:ring-primary',
                              toneClass,
                            )}
                          >
                            <span className="flex h-3.5 min-w-0 items-center justify-between gap-1">
                              <span className="flex min-w-0 items-center gap-0.5 overflow-hidden">
                                {status !== 'normal' && <StatusIcon status={status} className="size-3.5" decorative />}
                                {pos.longRun && <LongRunMark compact />}
                                {pos.broken && <BrokenMark compact />}
                              </span>
                              {value != null && (
                                <span className="shrink-0 font-mono text-[11px] tabular-nums text-foreground">
                                  {value.toFixed(1)}
                                </span>
                              )}
                            </span>
                            <span className="whitespace-nowrap font-mono text-[11px] font-semibold leading-4 tracking-tight">
                              {pos.containerNo}
                            </span>
                            {pos.remark ? (
                              <span className="flex min-w-0 items-center gap-0.5 text-[10px] leading-3 text-foreground">
                                <NotebookPen className="size-2.5 shrink-0" aria-hidden="true" />
                                <span className="truncate">{pos.remark}</span>
                              </span>
                            ) : (
                              <span className="h-3" aria-hidden="true" />
                            )}
                          </button>
                        )
                      }
                      return editable && unplaced.length > 0 ? (
                        <button
                          key={tier}
                          type="button"
                          onClick={() => setPlaceAt({ bay: bay.code, row, tier })}
                          className="flex h-16 w-24 items-center justify-center rounded-md border border-dashed text-muted-foreground hover:border-primary hover:text-primary"
                          aria-label={`${bay.code} 第 ${row} 行 ${tier} 樓擺櫃`}
                        >
                          <Plus className="size-4" aria-hidden="true" />
                        </button>
                      ) : (
                        <div key={tier} className="h-16 w-24 rounded-md border border-dashed" aria-hidden="true" />
                      )
                    })}
                  </div>
                ))}
              </div>
            </div>
          </section>
        )
      })}

      <RemarkViewer
        pos={viewing}
        editable={editable}
        onClose={() => setViewing(null)}
        onMove={(p) => {
          setViewing(null)
          setTarget(toMoveTarget(p))
        }}
        onBackfill={(p) => {
          setViewing(null)
          setBackfill(p)
        }}
      />
      <BackfillDialog
        pos={backfill}
        date={date}
        slots={slots}
        currentSlot={slot}
        onClose={() => setBackfill(null)}
        onMove={(p) => {
          setBackfill(null)
          setTarget(toMoveTarget(p))
        }}
      />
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

const CELL_SCROLL: ScrollIntoViewOptions = { block: 'center', inline: 'center' }

function toMoveTarget(pos: RoutePosition): MoveTarget {
  return {
    positionId: pos.id,
    logId: pos.logId,
    containerNo: pos.containerNo,
    bay: pos.bay,
    row: pos.row,
    tier: pos.tier,
  }
}

function RemarkViewer({
  pos,
  editable,
  onClose,
  onMove,
  onBackfill,
}: {
  pos: RoutePosition | null
  editable: boolean
  onClose: () => void
  onMove: (pos: RoutePosition) => void
  onBackfill: (pos: RoutePosition) => void
}) {
  const status = pos?.reading?.status ?? 'normal'
  return (
    <Dialog open={pos != null} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-sm">
        {pos && (
          <>
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2 font-mono">
                {pos.longRun && <LongRunMark />}
                {pos.broken && <BrokenMark />}
                {pos.containerNo}
              </DialogTitle>
              <DialogDescription className="flex flex-wrap items-center gap-2">
                <span>
                  {pos.bay} 第 {pos.row} 行 {pos.tier} 樓
                  {pos.reading?.value != null && `・${pos.reading.value.toFixed(1)}°C`}
                </span>
                {status !== 'normal' && (
                  <span className="flex items-center gap-1 text-foreground">
                    <StatusIcon status={status} className="size-3.5" decorative />
                    {STATUS_LABELS[status]}
                  </span>
                )}
              </DialogDescription>
            </DialogHeader>
            {pos.remark && (
              <div className="flex flex-col gap-1.5">
                <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <NotebookPen className="size-3.5" aria-hidden="true" />
                  備註
                </span>
                <p className="whitespace-pre-wrap break-words rounded-md bg-muted px-3 py-2 text-sm leading-relaxed">
                  {pos.remark}
                </p>
              </div>
            )}
            <DialogFooter>
              {editable && (
                <>
                  <Button type="button" variant="outline" onClick={() => onMove(pos)}>
                    移位
                  </Button>
                  <Button type="button" variant="outline" onClick={() => onBackfill(pos)}>
                    <Thermometer className="size-4" aria-hidden="true" />
                    後補溫度
                  </Button>
                </>
              )}
              <Button type="button" onClick={onClose}>
                關閉
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

const FLAG_STATUSES = ['alarm', 'defrost', 'tripped', 'rotating_plug', 'not_visible'] as const

function BayStatusCounts({ positions }: { positions: RoutePosition[] }) {
  const counts = FLAG_STATUSES.map((s) => ({
    status: s,
    n: positions.filter((p) => p.reading?.status === s).length,
  })).filter((c) => c.n > 0)
  const broken = positions.filter((p) => p.broken).length
  if (counts.length === 0 && broken === 0) return null
  return (
    <ul className="flex flex-wrap items-center gap-2" aria-label="狀態數量">
      {counts.map(({ status, n }) => (
        <li
          key={status}
          className="flex items-center gap-1 rounded-full border bg-background px-1.5 py-0.5 text-xs"
          aria-label={`${STATUS_LABELS[status]} ${n} 隻`}
        >
          <StatusIcon status={status} className="size-3.5" decorative />
          <span className="font-mono tabular-nums">{n}</span>
        </li>
      ))}
      {broken > 0 && (
        <li
          className="flex items-center gap-1 rounded-full border bg-background px-1.5 py-0.5 text-xs text-destructive"
          aria-label={`壞櫃 ${broken} 隻`}
        >
          <CrossIcon filled className="size-3.5" />
          <span className="font-mono tabular-nums">{broken}</span>
        </li>
      )}
    </ul>
  )
}

function Legend() {
  return (
    <div className="flex flex-col gap-2 text-xs text-muted-foreground" aria-label="圖例" role="group">
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm border-2 border-primary/50 bg-primary/10" aria-hidden="true" />
          已抄
        </li>
        <li className="flex items-center gap-1.5">
          <span className="size-3 rounded-sm border-2 bg-card" aria-hidden="true" />
          未抄
        </li>
        <li className="flex items-center gap-1.5">
          <span className="blink-broken size-3 rounded-sm border-2" aria-hidden="true" />
          壞櫃
        </li>
      </ul>
      <ul className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {FLAG_STATUSES.map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <StatusIcon status={s} decorative />
            {STATUS_LABELS[s]}
          </li>
        ))}
      </ul>
    </div>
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
