import { SheetRow } from '@/components/fridge/sheet-row'
import { fmtDate } from '@/lib/dates'
import type { FridgeRow, SheetSlot } from '@/lib/fridge-types'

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
  const gridCols = `2rem 2.25rem 11rem minmax(7.5rem,1fr) 4rem 5.5rem repeat(${slots.length}, 6.25rem) minmax(7rem,1fr)`
  const firstNew = rows.findIndex((r) => r.isNewToday)

  if (rows.length === 0) {
    return (
      <p className="rounded-lg border border-dashed bg-card p-10 text-center text-sm text-muted-foreground">
        今日未有雪櫃在場。{editable && '撳「入場」加第一隻。'}
      </p>
    )
  }

  return (
    <div className="overflow-x-auto rounded-lg border bg-card md:max-h-[calc(100svh-7.5rem)] md:overflow-auto md:overscroll-contain">
      <div role="table" aria-label={`${fmtDate(date)} 內部雪櫃表`} className="flex min-w-full flex-col md:w-max">
        <div
          role="row"
          className="sticky top-0 z-10 hidden items-center gap-2 border-b bg-muted px-3 py-2 text-xs font-semibold text-muted-foreground md:grid"
          style={{ gridTemplateColumns: gridCols }}
        >
          <span role="columnheader">#</span>
          <span role="columnheader">
            <span className="sr-only">操作</span>
          </span>
          <span role="columnheader">櫃號</span>
          <span role="columnheader">客戶</span>
          <span role="columnheader" className="text-right">
            Set
          </span>
          <span role="columnheader" className="pl-4">
            入場
          </span>
          {slots.map((s) => (
            <span role="columnheader" key={s.slot_time} className="text-center font-mono">
              {s.forced_label ?? s.label}
            </span>
          ))}
          <span role="columnheader">備註</span>
        </div>

        {rows.map((row, i) => (
          <div key={row.id} className="flex flex-col">
            {i === firstNew && (
              <div className="border-b border-t bg-secondary px-3 py-1.5 text-xs font-semibold text-secondary-foreground">
                今日入場
              </div>
            )}
            <SheetRow yard={yard} date={date} row={row} index={i} slots={slots} gridCols={gridCols} editable={editable} />
          </div>
        ))}
      </div>
    </div>
  )
}
