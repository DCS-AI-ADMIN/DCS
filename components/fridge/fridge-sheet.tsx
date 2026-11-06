import { Badge } from '@/components/ui/badge'
import { ReadingCell } from '@/components/fridge/reading-cell'
import { RemarkCell } from '@/components/fridge/remark-cell'
import { LongRunMark } from '@/components/long-run-mark'
import { RowActions } from '@/components/fridge/row-actions'
import { fmtDate, fmtTime, slotKey } from '@/lib/dates'
import type { FridgeRow, SheetSlot } from '@/lib/fridge-types'
import { cn } from '@/lib/utils'

export function FridgeSheet({
  yard,
  date,
  rows,
  slots,
  editable,
}: {
  yard: string
  date: string
  rows: FridgeRow[]
  slots: SheetSlot[]
  editable: boolean
}) {
  const gridCols = `2rem 9.5rem minmax(6rem,1fr) 3.5rem 4.5rem repeat(${slots.length}, 4.75rem) minmax(7rem,1fr) 2.5rem`
  const firstNew = rows.findIndex((r) => r.isNewToday)

  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
        今日未有雪櫃在場。{editable && '撳「入場」加第一隻。'}
      </p>
    )
  }

  return (
    <div className="overflow-x-auto rounded-lg border bg-card">
      <div role="table" aria-label={`${fmtDate(date)} 內部雪櫃表`} className="flex min-w-full flex-col md:w-max">
        <div
          role="row"
          className="sticky top-0 z-10 hidden items-center gap-2 border-b bg-muted px-3 py-2 text-xs font-semibold text-muted-foreground md:grid"
          style={{ gridTemplateColumns: gridCols }}
        >
          <span role="columnheader">#</span>
          <span role="columnheader">櫃號</span>
          <span role="columnheader">客戶</span>
          <span role="columnheader" className="text-right">
            Set
          </span>
          <span role="columnheader">入場</span>
          {slots.map((s) => (
            <span role="columnheader" key={s.slot_time} className="text-center font-mono">
              {s.forced_label ?? s.label}
            </span>
          ))}
          <span role="columnheader">備註</span>
          <span role="columnheader">
            <span className="sr-only">操作</span>
          </span>
        </div>

        {rows.map((row, i) => {
          const exited = row.exit_date === date
          const rowEditable = editable
          return (
            <div key={row.id} className="flex flex-col">
              {i === firstNew && (
                <div className="border-b border-t bg-secondary px-3 py-1.5 text-xs font-semibold text-secondary-foreground">
                  今日入場
                </div>
              )}
              <div
                role="row"
                className={cn(
                  'flex flex-col gap-3 border-b px-3 py-3 last:border-b-0 md:grid md:items-center md:gap-2 md:py-1.5',
                  exited && 'bg-muted/50',
                )}
                style={{ gridTemplateColumns: gridCols }}
              >
                <div className="flex items-start justify-between gap-3 md:contents">
                  <span role="cell" className="hidden font-mono text-xs tabular-nums text-muted-foreground md:block">
                    {i + 1}
                  </span>
                  <div role="cell" className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-1.5">
                      {row.long_run && <LongRunMark />}
                      <span className={cn('font-mono text-base font-semibold tracking-wide md:text-sm', exited && 'line-through decoration-1')}>
                        {row.container_no}
                      </span>
                    </span>
                    <span className="text-sm text-muted-foreground md:hidden">
                      {row.customer_name}・入場 {fmtDate(row.entry_date).slice(0, 5)} {fmtTime(row.entry_at)}
                      {row.set_point !== null && `・Set ${row.set_point.toFixed(1)}`}
                    </span>
                    {(exited || row.freeze_start_label) && (
                      <span className="flex flex-wrap gap-1">
                        {row.freeze_start_label && <Badge variant="secondary">{row.freeze_start_label}</Badge>}
                        {exited && (
                          <Badge variant="outline">
                            離場 {fmtTime(row.exit_at)}
                            {row.exit_label ? `・${row.exit_label}` : ''}
                          </Badge>
                        )}
                      </span>
                    )}
                  </div>
                  <span role="cell" className="hidden truncate text-sm md:block">
                    {row.customer_name}
                  </span>
                  <span role="cell" className="hidden text-right font-mono text-sm tabular-nums md:block">
                    {row.set_point !== null ? row.set_point.toFixed(1) : '—'}
                  </span>
                  <span role="cell" className="hidden font-mono text-xs leading-tight tabular-nums md:block">
                    {!row.isNewToday && <span className="block text-muted-foreground">{fmtDate(row.entry_date).slice(0, 5)}</span>}
                    {fmtTime(row.entry_at)}
                  </span>
                  {rowEditable && (
                    <div className="md:hidden">
                      <RowActions yard={yard} date={date} row={row} />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2 md:contents">
                  {slots.map((s) => (
                    <div role="cell" key={s.slot_time} className="flex flex-col gap-1 md:block">
                      <span className="font-mono text-xs text-muted-foreground md:hidden">{s.forced_label ?? s.label}</span>
                      <ReadingCell
                        logId={row.id}
                        date={date}
                        slot={slotKey(s.slot_time)}
                        label={`${row.container_no} ${s.label}`}
                        initial={row.readings[slotKey(s.slot_time)]}
                        setPoint={row.set_point}
                        disabled={!rowEditable}
                      />
                    </div>
                  ))}
                </div>

                <div role="cell">
                  <RemarkCell logId={row.id} date={date} initial={row.remark} disabled={!rowEditable} />
                </div>

                <div role="cell" className="hidden md:block">
                  {rowEditable && <RowActions yard={yard} date={date} row={row} />}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
