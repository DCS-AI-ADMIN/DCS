'use client'

import { useState } from 'react'
import { Lock, Pencil } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { BkControl } from '@/components/fridge/bk'
import { ReadingCell } from '@/components/fridge/reading-cell'
import { PoCell } from '@/components/fridge/po-cell'
import { RemarkCell } from '@/components/fridge/remark-cell'
import { LongRunMark } from '@/components/long-run-mark'
import { CheckOutDialog, RowActions } from '@/components/fridge/row-actions'
import { SetPointCell } from '@/components/fridge/set-point-cell'
import { fmtDate, fmtTime, hkDateOf, slotKey } from '@/lib/dates'
import type { FridgeRow, SheetSlot } from '@/lib/fridge-types'
import { cn } from '@/lib/utils'

function inFreezeWindow(key: string, start: string | null, end: string | null) {
  if (!start || !end) return true
  return start < end ? key >= start && key <= end : key >= start || key <= end
}

export function SheetRow({
  yard,
  date,
  row,
  index,
  slots,
  gridCols,
  editable,
}: {
  yard: string
  date: string
  row: FridgeRow
  index: number
  slots: SheetSlot[]
  gridCols: string
  editable: boolean
}) {
  const exited = row.exit_date === date && row.exit_at != null
  const [unlocked, setUnlocked] = useState(false)
  const [editExit, setEditExit] = useState(false)
  const rowEditable = editable && (!exited || unlocked)
  const exitTime = exited ? fmtTime(row.exit_at) : null
  const entryTime = row.entry_date === date && row.entry_at != null ? fmtTime(row.entry_at) : null
  const shownEntryDate = row.declared_entry_date ?? row.entry_date
  const freezeStopDate = row.freeze_stop_at ? hkDateOf(row.freeze_stop_at) : null
  const freezeStopTime =
    freezeStopDate == null || freezeStopDate > date ? null : freezeStopDate < date ? '' : fmtTime(row.freeze_stop_at)

  return (
    <div
      role="row"
      className={cn(
        'flex flex-col gap-3 border-b px-3 py-3 last:border-b-0 md:grid md:items-center md:gap-2 md:py-1.5',
        exited && 'bg-muted/50',
      )}
      style={{ gridTemplateColumns: gridCols }}
      data-log-id={row.id}
      data-container-no={row.container_no}
    >
      <div className="flex items-start gap-2 md:contents">
        <span role="cell" className="hidden font-mono text-xs tabular-nums text-muted-foreground md:block">
          {index + 1}
        </span>
        <div role="cell" className="shrink-0">
          {rowEditable && <RowActions yard={yard} date={date} row={row} />}
          {editable && exited && !unlocked && (
            <Lock className="m-2.5 size-4 text-muted-foreground" aria-label="已離場，已鎖定" />
          )}
        </div>
        <div role="cell" className="flex min-w-0 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-1.5">
            {row.long_run && <LongRunMark />}
            <span className={cn('font-mono text-lg font-semibold tracking-wide md:text-base', exited && 'line-through decoration-1')}>
              {row.container_no}
            </span>
          </span>
          <span className="text-base text-muted-foreground md:hidden">
            {row.customer_name}・入場 {fmtDate(shownEntryDate).slice(0, 5)} {row.entry_label ?? fmtTime(row.entry_at)}
            {!rowEditable && row.set_point !== null && `・Set ${row.set_point.toFixed(1)}`}
          </span>
          {row.po_required && (
            <span className="flex items-center gap-2 text-base text-muted-foreground md:hidden">
              P.O
              <PoCell yard={yard} date={date} logId={row.id} initial={row.po ?? ''} disabled={!rowEditable} />
            </span>
          )}
          {rowEditable && (
            <span className="flex items-center gap-2 text-base text-muted-foreground md:hidden">
              Set
              <SetPointCell
                logId={row.id}
                containerNo={row.container_no}
                initial={row.set_point}
                disabled={false}
                inputClassName="set-point-mobile"
              />
            </span>
          )}
          {(exited || row.freeze_start_label) && (
            <span className="flex flex-wrap items-center gap-1">
              {row.freeze_start_label && <Badge variant="secondary">{row.freeze_start_label}</Badge>}
              {exited && (
                <>
                  {unlocked ? (
                    <button type="button" onClick={() => setEditExit(true)} aria-label="修改離場時間">
                      <Badge variant="outline" className="cursor-pointer border-primary text-primary">
                        離場 {exitTime}
                        {row.exit_label ? `・${row.exit_label}` : ''}
                      </Badge>
                    </button>
                  ) : (
                    <Badge variant="outline">
                      離場 {exitTime}
                      {row.exit_label ? `・${row.exit_label}` : ''}
                    </Badge>
                  )}
                  {editable && (
                    <Button
                      type="button"
                      variant={unlocked ? 'secondary' : 'ghost'}
                      size="icon-xs"
                      aria-pressed={unlocked}
                      aria-label={unlocked ? '鎖返離場資料' : '修改離場資料'}
                      onClick={() => setUnlocked((v) => !v)}
                    >
                      <Pencil className="size-3.5" aria-hidden="true" />
                    </Button>
                  )}
                </>
              )}
            </span>
          )}
          {!exited && row.bk_at && (
            <span className="flex">
              <BkControl row={row} editable={rowEditable} />
            </span>
          )}
        </div>
        <div role="cell" className="hidden min-w-0 md:block">
          <span className="block truncate text-base font-medium">{row.customer_name}</span>
          {row.po_required && (
            <div className="mt-1">
              <PoCell yard={yard} date={date} logId={row.id} initial={row.po ?? ''} disabled={!rowEditable} compact />
            </div>
          )}
        </div>
        <div role="cell" className="hidden text-right md:block">
          <SetPointCell logId={row.id} containerNo={row.container_no} initial={row.set_point} disabled={!rowEditable} />
        </div>
        <span role="cell" className="hidden pl-2 font-mono text-xs leading-tight tabular-nums md:block">
          {shownEntryDate !== date && (
            <span className="block text-muted-foreground">{fmtDate(shownEntryDate).slice(0, 5)}</span>
          )}
          {row.entry_label ? <span className="font-sans font-semibold">{row.entry_label}</span> : fmtTime(row.entry_at)}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2 md:contents">
        {slots.map((s, slotIndex) => {
          const key = slotKey(s.slot_time)
          const hasReading = row.readings[key] != null
          const isOut =
            (exitTime != null && key > exitTime) || (freezeStopTime != null && key > freezeStopTime && !hasReading)
          const isNil =
            !isOut &&
            !hasReading &&
            ((entryTime != null && key < entryTime) || !inFreezeWindow(key, row.freeze_window_start, row.freeze_window_end))
          const fixedText = isOut ? '(OUT)' : isNil ? '<NIL>' : null
          return (
            <div role="cell" key={s.slot_time} data-slot={key} className="flex flex-col gap-1 md:block">
              <span className="font-mono text-xs text-muted-foreground md:hidden">{s.forced_label ?? s.label}</span>
              {fixedText ? (
                <input
                  readOnly
                  tabIndex={-1}
                  value={fixedText}
                  data-slot-index={slotIndex}
                  aria-label={`${row.container_no} ${s.label} ${isOut ? '已離場' : '未入場'}`}
                  className="temp-input h-10 w-full cursor-default rounded-md bg-muted text-center font-mono text-sm font-semibold text-muted-foreground outline-none"
                />
              ) : (
                <ReadingCell
                  logId={row.id}
                  date={date}
                  slot={key}
                  slotIndex={slotIndex}
                  label={`${row.container_no} ${s.label}`}
                  initial={row.readings[key]}
                  setPoint={row.set_point}
                  disabled={!rowEditable}
                />
              )}
            </div>
          )
        })}
      </div>

      <div role="cell">
        <RemarkCell logId={row.id} date={date} initial={row.remark} disabled={!rowEditable} />
      </div>

      {exited && (
        <CheckOutDialog
          yard={yard}
          date={date}
          row={row}
          open={editExit}
          onOpenChange={setEditExit}
          defaultTime={exitTime ?? undefined}
          edit
        />
      )}
    </div>
  )
}
