import { Badge } from '@/components/ui/badge'
import type { CustomerCell, CustomerSheet } from '@/lib/closing'
import { cn } from '@/lib/utils'

export function CustomerSheetTable({
  customer,
  slots,
}: {
  customer: CustomerSheet
  slots: { key: string; label: string | null }[]
}) {
  const headingId = `cust-${customer.id}`
  return (
    <div className="flex flex-col gap-2 rounded-md border bg-card">
      <div className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <h3 id={headingId} className="flex items-center gap-2 font-semibold">
          {customer.name}
          {customer.shortCode && <span className="font-mono text-xs text-muted-foreground">{customer.shortCode}</span>}
        </h3>
        <div className="flex items-center gap-2">
          {!customer.printSheet && <Badge variant="outline">唔使印</Badge>}
          <span className="text-sm text-muted-foreground">{customer.rows.length} 隻</span>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table aria-labelledby={headingId} className="w-full border-collapse text-sm">
          <thead>
            <tr className="text-muted-foreground">
              <th scope="col" className="sticky left-0 bg-card px-4 py-2 text-left font-medium">
                櫃號
              </th>
              {slots.map((s) => (
                <th key={s.key} scope="col" className="px-2 py-2 text-center font-mono font-medium tabular-nums">
                  {s.label || s.key}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {customer.rows.map((r) => (
              <tr key={r.id} className="border-t">
                <th scope="row" className="sticky left-0 bg-card px-4 py-2 text-left font-mono font-semibold">
                  {r.containerNo}
                </th>
                {slots.map((s) => (
                  <td key={s.key} className="px-1 py-1.5 text-center">
                    <Cell cell={r.cells[s.key]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function Cell({ cell }: { cell: CustomerCell | undefined }) {
  if (!cell || cell.source === 'blank') return <span className="sr-only">空</span>
  if (cell.source === 'no_source') {
    return (
      <span className="inline-block rounded-sm bg-destructive/15 px-1.5 font-mono text-destructive">
        ？<span className="sr-only">冇數據</span>
      </span>
    )
  }
  const filled = cell.source === 'estimated' || cell.source === 'set_point' || cell.source === 'previous'
  const note = FILL_NOTES[cell.source]
  return (
    <span
      className={cn(
        'inline-block whitespace-nowrap rounded-sm px-1.5 font-mono tabular-nums',
        cell.source === 'label' && 'text-muted-foreground',
        cell.source === 'actual' && 'font-semibold',
        filled && 'bg-accent text-accent-foreground',
      )}
      title={note}
    >
      {cell.display}
      {filled && <span aria-hidden="true">*</span>}
      {note && <span className="sr-only">（{note}）</span>}
    </span>
  )
}

const FILL_NOTES: Partial<Record<CustomerCell['source'], string>> = {
  estimated: '系統估算：按當日實際讀數推算',
  set_point: '系統估算：當日冇實際讀數，用 Set Point',
  previous: '系統估算：用上一日最後讀數',
}

export function CustomerSheetLegend() {
  return (
    <p className="text-sm text-muted-foreground">
      <span className="rounded-sm bg-accent px-1.5 font-mono text-accent-foreground">*</span>{' '}
      = 系統估算數值（冇人手抄溫，按當日前後實際讀數推算；全日冇讀數先用 Set Point）
    </p>
  )
}
